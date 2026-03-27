# API Documentation — complex-test

**Base URL:** `http://localhost:3000` (dev) / configured via `NEXT_PUBLIC_APP_URL`  
**Auth:** None (public endpoints, RLS disabled)  
**Content-Type:** `application/json` unless noted

---

## Endpoints

1. [POST /api/analyse](#1-post-apianalyse)
2. [POST /api/workflow](#2-post-apiworkflow)
3. [GET /api/submissions](#3-get-apisubmissions)
4. [GET /api/submissions/:id](#4-get-apisubmissionsid)

---

## 1. POST /api/analyse

Accepts a URL, fetches its content, streams an AI-generated summary back to the client, writes results to the database, and fire-and-forgets a background workflow run.

**Max duration:** 60 seconds

### Request

```http
POST /api/analyse
Content-Type: application/json
```

| Field | Type   | Required | Description           |
|-------|--------|----------|-----------------------|
| `url` | string | ✓        | Valid URL to analyse  |

```json
{ "url": "https://example.com/article" }
```

### Response — Success `200`

Plain text stream (`text/plain; charset=utf-8`). The body is the raw token stream from Claude. Once complete, the accumulated text is valid JSON:

```json
{
  "summary": "Concise summary of the page content.",
  "key_insights": [
    "Key point one",
    "Key point two",
    "Key point three"
  ]
}
```

Clients should read the stream incrementally for live display, then parse JSON from the full accumulated text for structured data.

**Submission state progression during request:**

| Phase | `submissions.status` |
|-------|----------------------|
| Record inserted | `pending` |
| Fetching remote URL | `fetching` |
| Streaming Claude output | `analysing` |
| Stream complete, DB written | `complete` |

**Side effects on completion:**
- Row inserted in `ai_summaries` (summary + key_insights)
- Row inserted in `ai_usage_log` (token counts + latency)
- `POST /api/workflow` triggered fire-and-forget

### Response — Errors

| Status | Body | Cause |
|--------|------|-------|
| `400` | `{ "error": "Invalid URL format" }` | Body missing or `url` not a valid URL |
| `422` | `{ "error": "Failed to fetch URL: HTTP 404", "submissionId": "<uuid>" }` | Remote URL returned non-2xx |
| `500` | `{ "error": "Service temporarily unavailable" }` | Supabase insert failed |
| `503` | `{ "error": "URL unreachable: Connection timed out", "submissionId": "<uuid>" }` | Remote fetch timed out (10 s) or network error |

> **Note:** On 422/503, the submission record still exists in the DB with `status = 'error'` and `error_message` populated. `submissionId` is returned so the client can reference it.

### Example

```bash
curl -X POST http://localhost:3000/api/analyse \
  -H "Content-Type: application/json" \
  -d '{"url": "https://news.ycombinator.com"}' \
  --no-buffer
```

---

## 2. POST /api/workflow

Runs a 6-step background workflow: fetches content (if needed), performs sentiment analysis and entity extraction via Claude, and stores results in `deep_analysis`. Intended to be triggered automatically by `/api/analyse` (fire-and-forget), but can be called manually.

**Max duration:** 300 seconds  
**Idempotent:** Yes — duplicate calls with the same `workflowRunId` are no-ops if already `complete`.

### Request

```http
POST /api/workflow
Content-Type: application/json
```

| Field           | Type   | Required | Description                                     |
|-----------------|--------|----------|-------------------------------------------------|
| `submissionId`  | string | ✓        | UUID of an existing submission                  |
| `workflowRunId` | string | ✓        | Unique run identifier (format: `wf_<uuid>_<ts>`)|

```json
{
  "submissionId": "a1b2c3d4-0000-0000-0000-000000000000",
  "workflowRunId": "wf_a1b2c3d4-0000-0000-0000-000000000000_1711540000000"
}
```

### Workflow Steps

| # | Step name | `workflow_runs.status` | `workflow_runs.step` | Action |
|---|-----------|----------------------|----------------------|--------|
| 1 | Record start | `started` | `record-start` | Upsert `workflow_runs` row; skip if already `complete` |
| 2 | Fetch content | `fetching` | `fetch-content` | Read `submissions.content`; re-fetch remote URL if null |
| 3 | Sentiment analysis | `analysing` | `analyse-sentiment` | `generateText` → Claude returns `{ sentiment, sentiment_confidence, categories }` |
| 4 | Entity extraction | `extracting` | `extract-entities` | `generateText` → Claude returns `{ people, companies, technologies }` |
| 5 | Store results | `categorising` | `store-results` | Upsert `deep_analysis`; insert two rows in `ai_usage_log` |
| 6 | Complete | `complete` | `complete` | Update `workflow_runs.completed_at`; set `submissions.status = 'complete'` |

### Response — Success `200`

```json
{
  "success": true,
  "workflowRunId": "wf_a1b2c3d4-0000-0000-0000-000000000000_1711540000000"
}
```

### Response — Errors

| Status | Body | Cause |
|--------|------|-------|
| `400` | `{ "error": "submissionId and workflowRunId are required" }` | Invalid/missing fields |
| `404` | `{ "error": "Submission not found" }` | `submissionId` does not exist |
| `500` | `{ "success": false, "error": "Workflow failed: <message>" }` | Any unhandled error; `workflow_runs.status` set to `error` |

### Example

```bash
curl -X POST http://localhost:3000/api/workflow \
  -H "Content-Type: application/json" \
  -d '{
    "submissionId": "a1b2c3d4-0000-0000-0000-000000000000",
    "workflowRunId": "wf_a1b2c3d4-0000-0000-0000-000000000000_1711540000000"
  }'
```

---

## 3. GET /api/submissions

Returns a paginated list of submissions, joined with their `deep_analysis` data. Supports category filtering (applied in-process after JOIN).

### Query Parameters

| Param      | Type    | Default | Description |
|------------|---------|---------|-------------|
| `category` | string  | —       | Filter to submissions whose `deep_analysis.categories` array contains this value (e.g. `technology`, `news`) |
| `limit`    | integer | `20`    | Page size (max `100`) |
| `offset`   | integer | `0`     | Number of records to skip (cursor-style pagination) |

> **Note:** The API uses `offset`/`limit` — the `page` parameter mentioned in briefings is **not** implemented. Use `offset = (page - 1) * limit` to convert.

### Response `200`

```json
{
  "submissions": [
    {
      "id": "a1b2c3d4-0000-0000-0000-000000000000",
      "url": "https://example.com/article",
      "title": "Example Article Title",
      "status": "complete",
      "created_at": "2026-03-27T12:00:00.000Z",
      "categories": ["technology", "ai"],
      "sentiment": "positive",
      "sentiment_confidence": 0.87
    }
  ],
  "total": 42,
  "limit": 20,
  "offset": 0
}
```

**Submission item fields:**

| Field | Type | Description |
|-------|------|-------------|
| `id` | uuid | Submission ID |
| `url` | string | Original submitted URL |
| `title` | string \| null | Extracted page title |
| `status` | string | `pending` \| `fetching` \| `analysing` \| `complete` \| `error` |
| `created_at` | ISO 8601 | Creation timestamp |
| `categories` | string[] \| null | From `deep_analysis` (null if workflow not yet complete) |
| `sentiment` | string \| null | `positive` \| `negative` \| `neutral` \| `mixed` \| null |
| `sentiment_confidence` | number \| null | 0–1 confidence score |

> `total` reflects the **unfiltered** count of all submissions. When `category` is active, `submissions.length` may be less than `limit` even though more pages exist.

### Response — Errors

| Status | Body | Cause |
|--------|------|-------|
| `500` | `{ "error": "Failed to fetch submissions" }` | Supabase query error |

### Example

```bash
# First page, no filter
curl "http://localhost:3000/api/submissions?limit=20&offset=0"

# Filter by category, second page
curl "http://localhost:3000/api/submissions?category=technology&limit=20&offset=20"
```

---

## 4. GET /api/submissions/:id

Returns full detail for a single submission, including its AI summary, deep analysis, and most recent workflow run.

### Path Parameter

| Param | Type | Description |
|-------|------|-------------|
| `id`  | uuid | Submission UUID |

### Response `200`

```json
{
  "submission": {
    "id": "a1b2c3d4-0000-0000-0000-000000000000",
    "url": "https://example.com/article",
    "title": "Example Article Title",
    "content": "Stripped plain-text content (up to 8000 chars)...",
    "status": "complete",
    "error_message": null,
    "created_at": "2026-03-27T12:00:00.000Z"
  },
  "summary": {
    "id": "b2c3d4e5-0000-0000-0000-000000000000",
    "submission_id": "a1b2c3d4-0000-0000-0000-000000000000",
    "summary": "A concise summary of the article.",
    "key_insights": ["Insight one", "Insight two"],
    "model_used": "claude-sonnet-4-5",
    "created_at": "2026-03-27T12:00:05.000Z"
  },
  "deep_analysis": {
    "id": "c3d4e5f6-0000-0000-0000-000000000000",
    "submission_id": "a1b2c3d4-0000-0000-0000-000000000000",
    "categories": ["technology", "ai"],
    "sentiment": "positive",
    "sentiment_confidence": 0.87,
    "entities": {
      "people": ["Sam Altman"],
      "companies": ["OpenAI", "Anthropic"],
      "technologies": ["GPT-4", "Claude"]
    },
    "model_used": "claude-sonnet-4-5",
    "created_at": "2026-03-27T12:00:30.000Z"
  },
  "workflow_run": {
    "id": "d4e5f6a7-0000-0000-0000-000000000000",
    "workflow_run_id": "wf_a1b2c3d4-0000-0000-0000-000000000000_1711540000000",
    "submission_id": "a1b2c3d4-0000-0000-0000-000000000000",
    "status": "complete",
    "step": "complete",
    "error": null,
    "started_at": "2026-03-27T12:00:06.000Z",
    "completed_at": "2026-03-27T12:00:35.000Z"
  }
}
```

> `summary`, `deep_analysis`, and `workflow_run` are `null` if not yet available (e.g., workflow still running).  
> `workflow_run` is the **most recent** run only (ordered by `started_at DESC`).

### Response — Errors

| Status | Body | Cause |
|--------|------|-------|
| `400` | `{ "error": "Invalid submission ID format" }` | `id` is not a valid UUID |
| `404` | `{ "error": "Submission not found" }` | No submission with that ID |

### Example

```bash
curl "http://localhost:3000/api/submissions/a1b2c3d4-0000-0000-0000-000000000000"
```

---

## Status Enumerations

### `submissions.status`
| Value | Meaning |
|-------|---------|
| `pending` | Record created, fetch not started |
| `fetching` | Fetching remote URL |
| `analysing` | Streaming Claude summary |
| `complete` | Analysis done |
| `error` | Failed at any stage; see `error_message` |

### `workflow_runs.status`
| Value | Meaning |
|-------|---------|
| `started` | Workflow recorded in DB |
| `fetching` | Reading/fetching page content |
| `analysing` | Running sentiment analysis |
| `extracting` | Running entity extraction |
| `categorising` | Writing results to DB |
| `complete` | All steps done |
| `error` | Failed; see `workflow_runs.error` |

### `deep_analysis.sentiment`
`positive` \| `negative` \| `neutral` \| `mixed`
