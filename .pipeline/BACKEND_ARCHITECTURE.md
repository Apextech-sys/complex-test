# BACKEND_ARCHITECTURE.md — complex-test
**Author:** Backend Specialist
**Date:** 2026-03-27
**Project:** Apextech-sys/complex-test

---

## 1. Overview

This document describes the backend architecture for the **background deep analysis workflow** in the URL Content Analyser. The workflow runs asynchronously after the streaming summary (`/api/analyse`) completes, performing categorisation, sentiment analysis, and entity extraction via Claude.

### Design Principles
- **Idempotent**: Each workflow step is safe to retry. The `workflow_run_id` acts as a distributed lock.
- **Observable**: The `workflow_runs` table provides full step-by-step progress visibility.
- **Fire-and-forget**: The workflow is triggered as a background POST from `/api/analyse` — the streaming response is never blocked.
- **No third-party workflow package**: Implemented as a standard Next.js App Router POST route with manual step tracking. No `@vercel/workflow` SDK dependency.

---

## 2. Endpoint: POST /api/workflow

**File location:** `src/app/api/workflow/route.ts`

**Trigger:** Called by `/api/analyse` after streaming completes (fire-and-forget `fetch()` with no `await`).

**Authentication:** None (internal endpoint; not exposed to public clients directly).

### Request Body
```typescript
{
  submissionId: string;    // UUID — matches submissions.id
  workflowRunId: string;   // Unique run identifier for idempotency (e.g. `wf_${submissionId}_${Date.now()}`)
}
```

### Response (success)
```json
{
  "success": true,
  "workflowRunId": "wf_abc123"
}
```

### Response (error)
```json
{
  "success": false,
  "error": "Workflow failed: <reason>"
}
```

### HTTP Status Codes
| Status | Condition |
|--------|-----------|
| 200 | Workflow completed successfully (or was already complete — idempotent no-op) |
| 400 | Missing `submissionId` or `workflowRunId` in request body |
| 404 | `submissionId` not found in `submissions` table |
| 500 | Unhandled internal error |

---

## 3. Workflow Steps

The workflow runs as a sequential series of labelled steps. Each step:
1. Checks if it has already been completed (idempotency guard)
2. Executes its work
3. Updates `workflow_runs` with the new `status` and `step` label

### Step 1: `record-start`

**Purpose:** Register this workflow run in the database. Idempotency anchor point.

**DB Operations:**
```sql
INSERT INTO workflow_runs (workflow_run_id, submission_id, status, step)
VALUES ($1, $2, 'started', 'record-start')
ON CONFLICT (workflow_run_id)
DO UPDATE SET step = 'record-start'
WHERE workflow_runs.status != 'complete';
```

**Idempotency check:**
- If the conflicting row has `status = 'complete'`, return 200 immediately — no further processing.
- If the conflicting row has `status = 'error'`, proceed to re-execute from the failed step (re-run from start for simplicity; the upsert pattern handles repeated writes safely).

**Column mapping (workflow_runs):**
- `workflow_run_id` → the unique run ID passed in the request
- `submission_id` → UUID from request body
- `status` → `'started'`
- `step` → `'record-start'`

---

### Step 2: `fetch-content`

**Purpose:** Ensure the submission's page content is available for AI analysis. Fetches if not already stored.

**Update workflow_runs:**
```sql
UPDATE workflow_runs
SET status = 'fetching', step = 'fetch-content'
WHERE workflow_run_id = $1;
```

**Logic:**
1. Read `submissions` row by `submission_id`:
   - Columns read: `id`, `url`, `content`, `status`
2. If `content IS NULL`:
   - Perform server-side `fetch(url, { signal: AbortSignal.timeout(30000) })`
   - Extract `<title>` tag content → `title`
   - Extract text body, truncate to 10,000 characters → `content`
   - On non-2xx response: throw error with `"Failed to fetch URL: HTTP <status_code>"`
   - On network failure: throw error with `"URL unreachable: <reason>"`
3. If `content IS NOT NULL`: skip fetch (already done by `/api/analyse`)
4. Update `submissions`:
   ```sql
   UPDATE submissions
   SET title = $1, content = $2
   WHERE id = $3 AND content IS NULL;
   ```
   (Conditional update — safe to skip if content already populated.)

**Column mapping (submissions):**
- `title` → extracted `<title>` tag value
- `content` → truncated page body text (max 10,000 chars)

---

### Step 3: `analyse-sentiment`

**Purpose:** Call Claude to classify the content's sentiment and assign content categories.

**Update workflow_runs:**
```sql
UPDATE workflow_runs
SET status = 'analysing', step = 'analyse-sentiment'
WHERE workflow_run_id = $1;
```

**AI Call:**
- SDK: `@ai-sdk/anthropic` — `generateText()` (non-streaming)
- Model: `claude-sonnet-4-5`
- Input: `submissions.content` (fetched in Step 2)
- Prompt instructs Claude to return **JSON only**:

```
Analyse the following web page content and return a JSON object with:
- "sentiment": one of "positive", "negative", "neutral", "mixed"
- "sentiment_confidence": a decimal between 0.00 and 1.00
- "categories": an array of 1-3 category strings from: technology, business, science, politics, health, entertainment, sports, education, finance, other

Content:
<content>

Return only valid JSON. No markdown, no explanation.
```

**Response parsing:**
```typescript
const parsed = JSON.parse(result.text);
// Validated fields:
// parsed.sentiment: "positive" | "negative" | "neutral" | "mixed"
// parsed.sentiment_confidence: number (0.00–1.00, rounded to 2 decimal places)
// parsed.categories: string[]
```

**Fallback on parse failure:** `sentiment = 'neutral'`, `sentiment_confidence = 0.50`, `categories = ['other']`

**Store intermediate result in memory** (passed to Step 5).

**Token tracking:** Capture `result.usage` for logging in Step 5.

---

### Step 4: `extract-entities`

**Purpose:** Call Claude to extract named entities from the content.

**Update workflow_runs:**
```sql
UPDATE workflow_runs
SET status = 'extracting', step = 'extract-entities'
WHERE workflow_run_id = $1;
```

**AI Call:**
- SDK: `@ai-sdk/anthropic` — `generateText()` (non-streaming)
- Model: `claude-sonnet-4-5`
- Input: `submissions.content`
- Prompt instructs Claude to return **JSON only**:

```
Extract named entities from the following web page content and return a JSON object with:
- "people": array of full names of people mentioned (max 10)
- "companies": array of company or organisation names mentioned (max 10)
- "technologies": array of technology names, frameworks, products, or tools mentioned (max 10)

If no entities of a type are found, return an empty array for that key.

Content:
<content>

Return only valid JSON. No markdown, no explanation.
```

**Response parsing:**
```typescript
const parsed = JSON.parse(result.text);
// Validated shape:
// { people: string[], companies: string[], technologies: string[] }
```

**Fallback on parse failure:** `{ people: [], companies: [], technologies: [] }`

**Store intermediate result in memory** (passed to Step 5).

**Token tracking:** Capture `result.usage` for combined logging in Step 5.

---

### Step 5: `store-results`

**Purpose:** Persist all deep analysis results to the database and log AI usage.

**Update workflow_runs:**
```sql
UPDATE workflow_runs
SET status = 'categorising', step = 'store-results'
WHERE workflow_run_id = $1;
```

**DB Operations:**

**1. Upsert into `deep_analysis`:**
```sql
INSERT INTO deep_analysis (
  submission_id,
  categories,
  sentiment,
  sentiment_confidence,
  entities,
  model_used
)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (submission_id)
DO UPDATE SET
  categories = EXCLUDED.categories,
  sentiment = EXCLUDED.sentiment,
  sentiment_confidence = EXCLUDED.sentiment_confidence,
  entities = EXCLUDED.entities,
  model_used = EXCLUDED.model_used;
```

**Column mapping (deep_analysis):**
| Column | Value |
|--------|-------|
| `submission_id` | UUID from request |
| `categories` | `string[]` from Step 3 Claude response |
| `sentiment` | `"positive" \| "negative" \| "neutral" \| "mixed"` from Step 3 |
| `sentiment_confidence` | `numeric(3,2)` from Step 3 (e.g. `0.87`) |
| `entities` | JSONB: `{ people: string[], companies: string[], technologies: string[] }` from Step 4 |
| `model_used` | `"claude-sonnet-4-5"` |

**2. Insert into `ai_usage_log` (two rows — one per Claude call):**
```sql
INSERT INTO ai_usage_log (
  submission_id,
  endpoint,
  model,
  prompt_tokens,
  completion_tokens,
  total_tokens,
  latency_ms
)
VALUES
  ($1, '/api/workflow/sentiment', 'claude-sonnet-4-5', $2, $3, $4, $5),
  ($1, '/api/workflow/entities',  'claude-sonnet-4-5', $6, $7, $8, $9);
```

**Column mapping (ai_usage_log):**
| Column | Value |
|--------|-------|
| `submission_id` | UUID from request |
| `endpoint` | `'/api/workflow/sentiment'` or `'/api/workflow/entities'` |
| `model` | `'claude-sonnet-4-5'` |
| `prompt_tokens` | From `result.usage.promptTokens` |
| `completion_tokens` | From `result.usage.completionTokens` |
| `total_tokens` | From `result.usage.totalTokens` |
| `latency_ms` | Measured with `Date.now()` delta around each `generateText()` call |

---

### Step 6: `complete`

**Purpose:** Mark the workflow and submission as fully complete.

**DB Operations:**

**1. Update `submissions`:**
```sql
UPDATE submissions
SET status = 'complete'
WHERE id = $1;
```

**Column mapping (submissions):**
- `status` → `'complete'`

**2. Update `workflow_runs`:**
```sql
UPDATE workflow_runs
SET status = 'complete',
    step = 'complete',
    completed_at = now()
WHERE workflow_run_id = $1;
```

**Column mapping (workflow_runs):**
- `status` → `'complete'`
- `step` → `'complete'`
- `completed_at` → `now()` (timestamptz)

---

## 4. Error Handling

Every step is wrapped in a `try/catch` block. On any uncaught error:

**1. Update `workflow_runs`:**
```sql
UPDATE workflow_runs
SET status = 'error',
    error = $1,
    completed_at = now()
WHERE workflow_run_id = $2;
```

**2. Update `submissions`:**
```sql
UPDATE submissions
SET status = 'error',
    error_message = $1
WHERE id = $2;
```

**3. Log the error** server-side via `console.error` for Vercel log capture.

**4. Return HTTP 500** with `{ "success": false, "error": "Workflow failed: <message>" }`.

### Per-Step Error Behaviours

| Step | Failure Mode | Error Message Pattern |
|------|--------------|-----------------------|
| `record-start` | DB connection failure | `"Failed to record workflow start: <pg error>"` |
| `fetch-content` | Non-2xx HTTP | `"Failed to fetch URL: HTTP <code>"` |
| `fetch-content` | Network/DNS failure | `"URL unreachable: <reason>"` |
| `fetch-content` | Timeout (30s) | `"URL unreachable: Connection timed out"` |
| `analyse-sentiment` | Claude API error | `"Sentiment analysis failed: <api error>"` |
| `analyse-sentiment` | JSON parse failure | Falls back to defaults; does NOT error the workflow |
| `extract-entities` | Claude API error | `"Entity extraction failed: <api error>"` |
| `extract-entities` | JSON parse failure | Falls back to `{people:[],companies:[],technologies:[]}` |
| `store-results` | DB write failure | `"Failed to store deep analysis: <pg error>"` |
| `complete` | DB write failure | `"Failed to mark workflow complete: <pg error>"` |

---

## 5. Idempotency Pattern

### Mechanism
The `workflow_run_id` field in `workflow_runs` has a `UNIQUE` constraint. This is the primary idempotency key.

### On Duplicate Invocation
```typescript
// Step 1 check — if already complete, bail out immediately
const existing = await db
  .from('workflow_runs')
  .select('status')
  .eq('workflow_run_id', workflowRunId)
  .single();

if (existing?.status === 'complete') {
  return Response.json({ success: true, workflowRunId }, { status: 200 });
}
```

### DB-Level Idempotency
- `workflow_runs` INSERT uses `ON CONFLICT (workflow_run_id) DO UPDATE` — safe to re-insert.
- `deep_analysis` INSERT uses `ON CONFLICT (submission_id) DO UPDATE` — safe to re-write results.
- `submissions` UPDATE is idempotent by nature (setting the same column values is a no-op).

### workflow_run_id Generation
Generated by the caller (`/api/analyse`) as:
```typescript
const workflowRunId = `wf_${submissionId}_${Date.now()}`;
```
This ensures each `POST /api/analyse` invocation produces a unique workflow run ID, preventing cross-request collisions while enabling safe retry within the same invocation.

---

## 6. Triggering

### Trigger Location
`src/app/api/analyse/route.ts` — after the streaming response completes successfully.

### Fire-and-Forget Pattern
```typescript
// After streamText completes:
const workflowRunId = `wf_${submissionId}_${Date.now()}`;

// Fire and forget — do NOT await
fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/workflow`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ submissionId, workflowRunId }),
}).catch((err) => {
  console.error('Failed to trigger workflow:', err);
  // Non-fatal — streaming result is already saved
});
```

**Key points:**
- No `await` — the streaming response is already sent to the client before workflow starts.
- Errors in triggering are logged but do not affect the streaming response.
- `NEXT_PUBLIC_APP_URL` must be set in Vercel environment variables (e.g. `https://complex-test.vercel.app`).

---

## 7. GET /api/submissions

**File location:** `src/app/api/submissions/route.ts`

### Query Parameters
| Parameter | Type | Default | Max | Description |
|-----------|------|---------|-----|-------------|
| `category` | string | — | — | Filter by category (array-contains) |
| `limit` | integer | 20 | 100 | Results per page |
| `offset` | integer | 0 | — | Pagination offset |

### SQL Query (single JOIN — no N+1)
```sql
SELECT
  s.id,
  s.url,
  s.title,
  s.status,
  s.created_at,
  da.categories,
  da.sentiment,
  da.sentiment_confidence
FROM submissions s
LEFT JOIN deep_analysis da ON da.submission_id = s.id
WHERE (
  $category::text IS NULL
  OR $category = ANY(da.categories)
)
ORDER BY s.created_at DESC
LIMIT $limit OFFSET $offset;
```

**Category filter:** Uses PostgreSQL array operator `= ANY(da.categories)` — matched by `idx_deep_analysis_categories` GIN index.

### Response Shape
```typescript
{
  submissions: Array<{
    id: string;
    url: string;
    title: string | null;
    status: 'pending' | 'fetching' | 'analysing' | 'complete' | 'error';
    created_at: string;          // ISO 8601
    categories: string[] | null; // null if no deep_analysis row yet
    sentiment: string | null;
    sentiment_confidence: number | null;
  }>;
  total: number;   // Total count (separate COUNT query)
  limit: number;
  offset: number;
}
```

### Total Count Query
```sql
SELECT COUNT(*) FROM submissions s
LEFT JOIN deep_analysis da ON da.submission_id = s.id
WHERE (
  $category::text IS NULL
  OR $category = ANY(da.categories)
);
```

---

## 8. GET /api/submissions/[id]

**File location:** `src/app/api/submissions/[id]/route.ts`

### SQL Query (single query with LEFT JOINs)
```sql
SELECT
  s.id,
  s.url,
  s.title,
  s.status,
  s.error_message,
  s.created_at,

  ais.id          AS summary_id,
  ais.summary,
  ais.key_insights,
  ais.model_used  AS summary_model_used,
  ais.created_at  AS summary_created_at,

  da.id                   AS da_id,
  da.categories,
  da.sentiment,
  da.sentiment_confidence,
  da.entities,
  da.model_used           AS da_model_used,
  da.created_at           AS da_created_at,

  wr.id               AS wr_id,
  wr.workflow_run_id,
  wr.status           AS wr_status,
  wr.step             AS wr_step,
  wr.error            AS wr_error,
  wr.started_at,
  wr.completed_at

FROM submissions s
LEFT JOIN ai_summaries ais ON ais.submission_id = s.id
LEFT JOIN deep_analysis da ON da.submission_id = s.id
LEFT JOIN workflow_runs wr ON wr.submission_id = s.id
WHERE s.id = $1::uuid
LIMIT 1;
```

### UUID Validation
```typescript
// Validate UUID format before hitting DB
const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (!uuidRegex.test(id)) {
  return Response.json({ error: 'Invalid submission ID format' }, { status: 400 });
}
```

### Response Shape
```typescript
{
  submission: {
    id: string;
    url: string;
    title: string | null;
    status: string;
    error_message: string | null;
    created_at: string;
  };
  summary: {
    id: string;
    summary: string | null;
    key_insights: string[] | null;
    model_used: string | null;
    created_at: string;
  } | null;
  deep_analysis: {
    id: string;
    categories: string[] | null;
    sentiment: string | null;
    sentiment_confidence: number | null;
    entities: { people: string[]; companies: string[]; technologies: string[] } | null;
    model_used: string | null;
    created_at: string;
  } | null;
  workflow_run: {
    id: string;
    workflow_run_id: string;
    status: string;
    step: string | null;
    error: string | null;
    started_at: string;
    completed_at: string | null;
  } | null;
}
```

**404 response** (submission not found):
```json
{ "error": "Submission not found" }
```

---

## 9. Environment Variables

All environment variables are required. Set in Vercel project settings (team: `apextechs-projects`).

| Variable | Value | Used In |
|----------|-------|---------|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://fgajpdyyjzbumkdcpqpm.supabase.co` | All routes (Supabase client) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...` (from SCHEMA_REPORT.md) | All routes (Supabase client) |
| `ANTHROPIC_API_KEY` | (from CREDENTIALS.md) | `/api/workflow` (Steps 3 & 4) |
| `NEXT_PUBLIC_APP_URL` | `https://complex-test.vercel.app` | `/api/analyse` (workflow trigger URL) |

**Note:** `NEXT_PUBLIC_` prefix makes the Supabase vars available in both server and client components. `ANTHROPIC_API_KEY` is server-only (no `NEXT_PUBLIC_` prefix).

---

## 10. Supabase Client Configuration

**File location:** `src/lib/supabase.ts`

```typescript
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Server-side client (used in API routes)
export const supabase = createClient(supabaseUrl, supabaseAnonKey);
```

**Project details:**
- Project ID: `fgajpdyyjzbumkdcpqpm`
- Region: `eu-west-2`
- Supabase URL: `https://fgajpdyyjzbumkdcpqpm.supabase.co`

---

## 11. Full Workflow Route Implementation Skeleton

**File:** `src/app/api/workflow/route.ts`

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { generateText } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { supabase } from '@/lib/supabase';

export const maxDuration = 300; // 5 minutes — Vercel Pro limit

export async function POST(req: NextRequest) {
  let submissionId: string | undefined;
  let workflowRunId: string | undefined;

  try {
    const body = await req.json();
    submissionId = body.submissionId;
    workflowRunId = body.workflowRunId;

    if (!submissionId || !workflowRunId) {
      return NextResponse.json(
        { error: 'submissionId and workflowRunId are required' },
        { status: 400 }
      );
    }

    // ── Step 1: record-start ──────────────────────────────────────────────
    const { data: existing } = await supabase
      .from('workflow_runs')
      .select('status')
      .eq('workflow_run_id', workflowRunId)
      .single();

    if (existing?.status === 'complete') {
      return NextResponse.json({ success: true, workflowRunId });
    }

    await supabase.from('workflow_runs').upsert(
      { workflow_run_id: workflowRunId, submission_id: submissionId, status: 'started', step: 'record-start' },
      { onConflict: 'workflow_run_id' }
    );

    // ── Step 2: fetch-content ─────────────────────────────────────────────
    await supabase
      .from('workflow_runs')
      .update({ status: 'fetching', step: 'fetch-content' })
      .eq('workflow_run_id', workflowRunId);

    const { data: submission } = await supabase
      .from('submissions')
      .select('id, url, content')
      .eq('id', submissionId)
      .single();

    if (!submission) {
      return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
    }

    let content = submission.content;
    if (!content) {
      const response = await fetch(submission.url, {
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) {
        throw new Error(`Failed to fetch URL: HTTP ${response.status}`);
      }
      const html = await response.text();
      const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      const title = titleMatch?.[1]?.trim() ?? null;
      content = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 10000);

      await supabase
        .from('submissions')
        .update({ title, content })
        .eq('id', submissionId)
        .is('content', null);
    }

    // ── Step 3: analyse-sentiment ─────────────────────────────────────────
    await supabase
      .from('workflow_runs')
      .update({ status: 'analysing', step: 'analyse-sentiment' })
      .eq('workflow_run_id', workflowRunId);

    const sentimentStart = Date.now();
    const sentimentResult = await generateText({
      model: anthropic('claude-sonnet-4-5'),
      prompt: `Analyse the following web page content and return a JSON object with:
- "sentiment": one of "positive", "negative", "neutral", "mixed"
- "sentiment_confidence": a decimal between 0.00 and 1.00
- "categories": an array of 1-3 strings from: technology, business, science, politics, health, entertainment, sports, education, finance, other

Content:
${content}

Return only valid JSON. No markdown, no explanation.`,
    });
    const sentimentLatency = Date.now() - sentimentStart;

    let sentiment = 'neutral';
    let sentimentConfidence = 0.50;
    let categories: string[] = ['other'];
    try {
      const parsed = JSON.parse(sentimentResult.text);
      sentiment = parsed.sentiment ?? 'neutral';
      sentimentConfidence = Math.min(1, Math.max(0, Number(parsed.sentiment_confidence ?? 0.5)));
      categories = Array.isArray(parsed.categories) ? parsed.categories : ['other'];
    } catch {
      // Use fallback defaults
    }

    // ── Step 4: extract-entities ──────────────────────────────────────────
    await supabase
      .from('workflow_runs')
      .update({ status: 'extracting', step: 'extract-entities' })
      .eq('workflow_run_id', workflowRunId);

    const entitiesStart = Date.now();
    const entitiesResult = await generateText({
      model: anthropic('claude-sonnet-4-5'),
      prompt: `Extract named entities from the following web page content and return a JSON object with:
- "people": array of full names of people mentioned (max 10)
- "companies": array of company or organisation names mentioned (max 10)
- "technologies": array of technology names, frameworks, products, or tools mentioned (max 10)

If no entities of a type are found, return an empty array.

Content:
${content}

Return only valid JSON. No markdown, no explanation.`,
    });
    const entitiesLatency = Date.now() - entitiesStart;

    let entities = { people: [] as string[], companies: [] as string[], technologies: [] as string[] };
    try {
      const parsed = JSON.parse(entitiesResult.text);
      entities = {
        people: Array.isArray(parsed.people) ? parsed.people : [],
        companies: Array.isArray(parsed.companies) ? parsed.companies : [],
        technologies: Array.isArray(parsed.technologies) ? parsed.technologies : [],
      };
    } catch {
      // Use empty fallback
    }

    // ── Step 5: store-results ─────────────────────────────────────────────
    await supabase
      .from('workflow_runs')
      .update({ status: 'categorising', step: 'store-results' })
      .eq('workflow_run_id', workflowRunId);

    await supabase.from('deep_analysis').upsert(
      {
        submission_id: submissionId,
        categories,
        sentiment,
        sentiment_confidence: sentimentConfidence,
        entities,
        model_used: 'claude-sonnet-4-5',
      },
      { onConflict: 'submission_id' }
    );

    await supabase.from('ai_usage_log').insert([
      {
        submission_id: submissionId,
        endpoint: '/api/workflow/sentiment',
        model: 'claude-sonnet-4-5',
        prompt_tokens: sentimentResult.usage?.promptTokens ?? null,
        completion_tokens: sentimentResult.usage?.completionTokens ?? null,
        total_tokens: sentimentResult.usage?.totalTokens ?? null,
        latency_ms: sentimentLatency,
      },
      {
        submission_id: submissionId,
        endpoint: '/api/workflow/entities',
        model: 'claude-sonnet-4-5',
        prompt_tokens: entitiesResult.usage?.promptTokens ?? null,
        completion_tokens: entitiesResult.usage?.completionTokens ?? null,
        total_tokens: entitiesResult.usage?.totalTokens ?? null,
        latency_ms: entitiesLatency,
      },
    ]);

    // ── Step 6: complete ──────────────────────────────────────────────────
    await supabase
      .from('submissions')
      .update({ status: 'complete' })
      .eq('id', submissionId);

    await supabase
      .from('workflow_runs')
      .update({ status: 'complete', step: 'complete', completed_at: new Date().toISOString() })
      .eq('workflow_run_id', workflowRunId);

    return NextResponse.json({ success: true, workflowRunId });

  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[workflow] Error:', message);

    // Best-effort error state updates
    if (workflowRunId) {
      await supabase
        .from('workflow_runs')
        .update({ status: 'error', error: message, completed_at: new Date().toISOString() })
        .eq('workflow_run_id', workflowRunId);
    }
    if (submissionId) {
      await supabase
        .from('submissions')
        .update({ status: 'error', error_message: message })
        .eq('id', submissionId);
    }

    return NextResponse.json(
      { success: false, error: `Workflow failed: ${message}` },
      { status: 500 }
    );
  }
}
```

---

## 12. Key Decisions

| Decision | Rationale |
|----------|-----------|
| Standard POST route (no `@vercel/workflow`) | No package dependency; manual step tracking provides identical observability via `workflow_runs` table |
| Two separate `generateText` calls (steps 3 & 4) | Separation of concerns; each step logged independently in `ai_usage_log`; reduces prompt complexity and improves JSON parse reliability |
| JSON-only prompts with fallback defaults | Prevents workflow failure on malformed Claude responses; deep analysis degrades gracefully |
| `ON CONFLICT ... DO UPDATE` upserts | Idempotent at DB level; safe for retries without manual pre-check queries |
| Fire-and-forget trigger from `/api/analyse` | Streaming response is never blocked; workflow runs fully independently |
| `maxDuration = 300` on route export | Vercel Pro allows up to 5-minute function execution; accommodates two sequential Claude calls + DB operations |
| `AbortSignal.timeout(30000)` for URL fetch | Standard timeout without requiring external libraries |
| GIN index on `deep_analysis.categories` | Efficient `= ANY()` array-contains filtering for `GET /api/submissions?category=` |

---

*End of BACKEND_ARCHITECTURE.md*
