# Data Flow Documentation — complex-test

---

## Overview

The app has four distinct data flows:

1. **URL Submission** — user submits URL → DB insert → fetch → stream → workflow trigger
2. **Streaming Analysis** — client ↔ API ↔ Claude ↔ DB writes in real time
3. **Background Workflow** — 6-step async pipeline for deep analysis
4. **Dashboard** — client-driven polling with JOIN queries and category filtering

---

## 1. URL Submission Flow (end-to-end)

**Trigger:** User enters a URL in `UrlForm` and clicks Analyse.

```
1.  [Client]  POST /api/analyse { url }
2.  [API]     Validate URL via Zod schema
3.  [API]     INSERT submissions { url, status: 'pending' }  → get submissionId
4.  [API]     UPDATE submissions SET status = 'fetching'
5.  [API]     fetch(url) with 10s timeout, User-Agent spoofing
6.  [API]     Parse HTML → stripHtml() → truncate(8000 chars), extractTitle()
              On error → UPDATE status = 'error', error_message; return 422/503
7.  [API]     UPDATE submissions SET title, content, status = 'analysing'
8.  [API]     streamText(claude-sonnet-4-5, pageContent) → stream response to client
              [concurrent with streaming]
              onFinish callback fires after last token:
9.  [API]     Parse JSON from accumulated text → { summary, key_insights }
10. [API]     INSERT ai_summaries { submission_id, summary, key_insights, model_used }
11. [API]     INSERT ai_usage_log { tokens, latency_ms }
12. [API]     UPDATE submissions SET status = 'complete'
13. [API]     fetch('/api/workflow', { submissionId, workflowRunId }) [fire-and-forget]
```

**Result:** Client has streamed summary text; DB has `submissions` + `ai_summaries` rows; background workflow is queued.

---

## 2. Streaming Analysis Flow

**Client side (`useAnalyse` hook + `StreamingResult` component):**

```
[Client]  analyse(url) called
          → state: status='pending', isStreaming=true, summaryText=''
          → POST /api/analyse
          → response.body.getReader() → ReadableStream

          loop:
            reader.read() → { done, value }
            decode chunk → append to fullText
            setSummaryText(fullText)   ← React re-renders with each chunk
          end loop

          → try parse JSON from fullText for structured { summary, key_insights }
          → state: status='complete', isStreaming=false
```

**Server side (Vercel AI SDK `streamText`):**

```
[API]   streamText({
          model: anthropic('claude-sonnet-4-5'),
          system: SUMMARY_SYSTEM_PROMPT,
          messages: [{ role: 'user', content: pageContent }]
        })
        → yields token chunks via ReadableStream
        → client receives raw token bytes (plain text, not SSE)
        → onFinish: DB writes (ai_summaries, ai_usage_log, submissions update)
        → onFinish: trigger /api/workflow
```

**Expected AI output format** (streamed as plain text, parsed as JSON on completion):

```json
{
  "summary": "...",
  "key_insights": ["...", "...", "..."]
}
```

**DB writes during streaming:**

| Timing | Table | Operation |
|--------|-------|-----------|
| Before stream starts | `submissions` | UPDATE status=`analysing` |
| After stream ends | `ai_summaries` | INSERT |
| After stream ends | `ai_usage_log` | INSERT |
| After stream ends | `submissions` | UPDATE status=`complete` |

---

## 3. Background Workflow Flow

**Trigger:** Fire-and-forget `fetch('/api/workflow')` from `onFinish` in `/api/analyse`.

**Idempotency key:** `workflowRunId = wf_<submissionId>_<timestamp>` — duplicate calls skip if already `complete`.

```
Step 1: record-start
  UPSERT workflow_runs { workflow_run_id, submission_id, status='started', step='record-start' }
  Check: if existing.status === 'complete' → return early (idempotent)

Step 2: fetch-content  [status='fetching', step='fetch-content']
  SELECT submissions.content WHERE id = submissionId
  If content IS NULL:
    fetch(submission.url, 30s timeout)
    Strip HTML → plain text (10,000 char cap)
    UPDATE submissions SET title, content

Step 3: analyse-sentiment  [status='analysing', step='analyse-sentiment']
  generateText(claude-sonnet-4-5, SENTIMENT_ANALYSIS_PROMPT + content)
  Parse JSON → { sentiment, sentiment_confidence, categories }
  Fallback: sentiment='neutral', confidence=0.5, categories=['other']

Step 4: extract-entities  [status='extracting', step='extract-entities']
  generateText(claude-sonnet-4-5, ENTITY_EXTRACTION_PROMPT + content)
  Parse JSON → { people: [], companies: [], technologies: [] }
  Fallback: all empty arrays

Step 5: store-results  [status='categorising', step='store-results']
  UPSERT deep_analysis { categories, sentiment, sentiment_confidence, entities, model_used }
    ON CONFLICT(submission_id) → update
  INSERT ai_usage_log × 2 (sentiment + entities calls)

Step 6: complete  [status='complete', step='complete']
  UPDATE submissions SET status='complete'
  UPDATE workflow_runs SET status='complete', completed_at=NOW()
```

**Error handling:** Any exception → `workflow_runs.status = 'error'`, `submissions.status = 'error'`, returns `500`.

**DB state transitions:**

```
workflow_runs.status:
  started → fetching → analysing → extracting → categorising → complete
                                                               └→ error (any step)

submissions.status (workflow phase):
  [already 'complete' from analyse phase]
  Re-set to 'complete' at step 6 (no intermediate changes during workflow)
```

---

## 4. Dashboard Data Flow

**Component:** `page.tsx` dashboard using `useSubmissions` hook + `FilterBar` + `DashboardCard`.

```
[Mount]   useSubmissions() initialises:
            activeCategory = null, offset = 0, limit = 20

[Effect]  fetchSubmissions(category=null, offset=0)
            → GET /api/submissions?limit=20&offset=0
            → Supabase query:
                SELECT submissions.*, deep_analysis(categories, sentiment, sentiment_confidence)
                ORDER BY created_at DESC
                RANGE [0, 19]
            → Flatten JOIN: merge deep_analysis fields into each submission item
            → Apply category filter in-process (JS .filter())
            → Return { submissions[], total, limit, offset }
            → setState: submissions, total

[Category filter change]
  setActiveCategory('technology')
  → Effect re-runs: fetchSubmissions('technology', 0)
  → Same query; server returns all submissions with deep_analysis joined
  → Category filter applied in API handler (JS, not SQL)
  → Resets offset to 0

[Load more / pagination]
  loadMore() → offset += 20
  → GET /api/submissions?category=<cat>&limit=20&offset=20
  → append=true → setState: [...prev, ...newSubmissions]

[Detail view]
  User clicks card → navigate to /submission/[id]
  → GET /api/submissions/:id
  → Supabase: 4 separate SELECT queries (submissions, ai_summaries, deep_analysis, workflow_runs)
  → Render full detail with useDeepAnalysisPoll for workflow status
```

**Polling behaviour (`useDeepAnalysisPoll`):**  
Polls `GET /api/submissions/:id` until `deep_analysis` is present or `workflow_run.status === 'complete'`. Used on the submission detail page to surface results as the background workflow finishes.

---

## 5. Sequence Diagram

```
Client          /api/analyse        /api/workflow       Supabase            Claude
  │                  │                    │                 │                  │
  │──POST /analyse──>│                    │                 │                  │
  │                  │──INSERT submissions──────────────────>│                  │
  │                  │<──── submissionId ──────────────────│                  │
  │                  │──UPDATE status='fetching'────────────>│                  │
  │                  │                    │                 │                  │
  │                  │──fetch(url)──────────────────────────────────────────>  │ (external)
  │                  │<──── HTML ───────────────────────────────────────────   │
  │                  │──UPDATE status='analysing', content──>│                  │
  │                  │                    │                 │                  │
  │                  │──streamText(content)────────────────────────────────────>│
  │<─── chunk 1 ─────│<─── token stream ───────────────────────────────────────│
  │<─── chunk 2 ─────│                    │                 │                  │
  │<─── chunk N ─────│                    │                 │                  │
  │                  │  [onFinish]        │                 │                  │
  │                  │──INSERT ai_summaries────────────────>│                  │
  │                  │──INSERT ai_usage_log────────────────>│                  │
  │                  │──UPDATE status='complete'────────────>│                  │
  │                  │──POST /workflow (fire&forget)─>│      │                  │
  │                  │                    │           │      │                  │
  │ [stream done]    │                    │  Step 1: UPSERT workflow_runs──────>│
  │                  │                    │  Step 2: SELECT submissions.content>│
  │                  │                    │  Step 3: generateText(sentiment)────>│
  │                  │                    │          <── { sentiment, cats } ───│
  │                  │                    │  Step 4: generateText(entities)─────>│
  │                  │                    │          <── { people, companies }──│
  │                  │                    │  Step 5: UPSERT deep_analysis───────>│
  │                  │                    │          INSERT ai_usage_log × 2────>│
  │                  │                    │  Step 6: UPDATE workflow_runs=complete>
  │                  │                    │          UPDATE submissions=complete─>│
  │                  │                    │                 │                  │
  │──GET /submissions/:id─────────────────────────────────>│                  │
  │<── { submission, summary, deep_analysis, workflow_run }─│                  │
```

---

## Key Design Decisions

| Decision | Detail |
|----------|--------|
| **Streaming** | Uses Vercel AI SDK `streamText` → raw text stream (not SSE). Client reads `ReadableStream` directly. |
| **Workflow trigger** | Fire-and-forget `fetch()` from `onFinish` callback. No queue; workflow runs synchronously in its own Next.js handler (300s max). |
| **Category filtering** | Applied in JS after DB query, not in SQL — allows Supabase PostgREST JOIN without array-contains complexity. |
| **Pagination** | Offset-based (`offset` + `limit`). `total` is always the unfiltered count. |
| **Idempotency** | Workflow uses `workflowRunId` for deduplication via `UPSERT ON CONFLICT`. |
| **Content reuse** | Workflow re-uses `submissions.content` if already populated by `/api/analyse`; re-fetches only if null. |
