# QA Report — complex-test (URL Content Analyser)
**QA Engineer:** QA Agent
**Date:** 2026-03-27
**Project:** Apextech-sys/complex-test
**Build:** ✅ PASSES (`npm run build` — clean compile, no TypeScript errors)

---

## Executive Summary

The build passes and the core architecture is solid. However, **two critical functional bugs** were identified that prevent the app from working correctly end-to-end:
1. The `submissionId` is never returned to the client after streaming, so the DeepAnalysisCard **never populates** for new analyses on the home page.
2. The `GET /api/submissions` category filter is **client-side only**, not server-side — violating the spec and producing an incorrect `total` count.

Additionally, there are medium-severity gaps and missing deliverables (no test files). Full detail below.

---

## Check 1: Column Name Consistency

**Status: ✅ PASS**

All source files use exact column names from SCHEMA_REPORT.md.

| Table | Expected Columns | Result |
|-------|-----------------|--------|
| `submissions` | id, url, title, content, status, error_message, created_at | ✅ Exact match |
| `ai_summaries` | id, submission_id, summary, key_insights, model_used, created_at | ✅ Exact match |
| `deep_analysis` | id, submission_id, categories, sentiment, sentiment_confidence, entities, model_used, created_at | ✅ Exact match |
| `workflow_runs` | id, workflow_run_id, submission_id, status, step, error, started_at, completed_at | ✅ Exact match |
| `ai_usage_log` | id, submission_id, endpoint, model, prompt_tokens, completion_tokens, total_tokens, latency_ms, created_at | ✅ Exact match |

No incorrect column names found in any source file.

---

## Check 2: API Endpoints

### POST /api/analyse
**Status: ⚠️ PARTIAL PASS — 1 critical bug**

- ✅ Uses `streamText` with `anthropic('claude-sonnet-4-5')`
- ✅ Inserts to `submissions` with `status = 'pending'`
- ✅ Updates status through `fetching` → `analysing` → `complete`
- ✅ Inserts to `ai_summaries` in `onFinish`
- ✅ Inserts to `ai_usage_log` in `onFinish`
- ✅ Fires workflow trigger (fire-and-forget)
- ✅ Error handling updates submission status
- ✅ Zod validation on input
- ❌ **CRITICAL: `submissionId` is never sent to the client.** The route uses `result.toTextStreamResponse()` (text-only stream). The client (`useAnalyse.ts`) has no mechanism to receive the `submissionId` from the success path. `submissionId` stays `null` in the hook state throughout a successful analysis.
- ⚠️ Uses `toTextStreamResponse()` instead of `toDataStreamResponse()` as specified in PLAN_JOINT.md — the client is written to handle raw text (consistent internally), but data channels (needed to pass `submissionId`) are unavailable.

### POST /api/workflow
**Status: ✅ PASS**

- ✅ `generateText` used for both AI calls
- ✅ 6 steps tracked in `workflow_runs` with correct status values:
  - Step 1: `status='started'`, `step='record-start'`
  - Step 2: `status='fetching'`, `step='fetch-content'`
  - Step 3: `status='analysing'`, `step='analyse-sentiment'`
  - Step 4: `status='extracting'`, `step='extract-entities'`
  - Step 5: `status='categorising'`, `step='store-results'`
  - Step 6: `status='complete'`, `step='complete'`
- ✅ All statuses valid per schema CHECK constraint
- ✅ Idempotent: UPSERT on `workflow_run_id`; returns 200 immediately if already complete
- ✅ Error handling updates both `workflow_runs.status='error'` and `submissions.status='error'`
- ✅ UPSERT on `deep_analysis` with `onConflict: 'submission_id'`
- ✅ Two `ai_usage_log` entries inserted (one per AI call)
- ✅ Zod validation on input

### GET /api/submissions
**Status: ❌ CRITICAL BUG — category filter is client-side**

- ✅ Returns submissions list with joined deep_analysis data
- ✅ Pagination (limit/offset)
- ✅ Response shape matches `SubmissionsResponse` type
- ❌ **CRITICAL: Category filter is implemented client-side.** The `category` query param is ignored by the Supabase query. All rows are fetched, then filtered in JavaScript. This:
  - Violates AC-8.7: "server-side using a SQL array-contains query (`'value' = ANY(deep_analysis.categories)`)"
  - Does NOT use the GIN index `idx_deep_analysis_categories`
  - Returns incorrect `total` count (always counts all submissions, not category-filtered subset)
  - Will break for large datasets (fetches all rows on every filter operation)

**Relevant code:**
```typescript
// ❌ category param ignored in Supabase query
let query = supabase.from('submissions').select(`...`);
// ❌ filter applied in JS after fetch
.filter((item) => {
  if (!category) return true;
  const cats = item.categories;
  return Array.isArray(cats) && (cats as string[]).includes(category);
});
// ❌ total count ignores category filter
const { count } = await supabase.from('submissions').select('id', { count: 'exact', head: true });
```

### GET /api/submissions/[id]
**Status: ✅ PASS with minor note**

- ✅ UUID format validation (400 on invalid)
- ✅ 404 on unknown ID
- ✅ Returns `submission`, `summary`, `deep_analysis`, `workflow_run` (null when absent)
- ✅ `workflow_run` ordered by `started_at DESC`, limit 1
- ⚠️ **Minor:** Uses 4 separate queries instead of a single LEFT JOIN as specified in PLAN_JOINT.md. Functionally correct but not optimal.
- ⚠️ **Minor:** Returns 404 on any Supabase error (not just "not found") — could mask real 500 errors.

---

## Check 3: AI SDK Usage

**Status: ✅ PASS**

- ✅ `streamText` with `anthropic('claude-sonnet-4-5')` in `/api/analyse`
- ✅ `generateText` in `/api/workflow` for both sentiment and entity calls
- ✅ `onFinish` handler correctly receives `{ text, usage }` and persists results
- ✅ `usage.inputTokens`, `usage.outputTokens`, `usage.totalTokens` used correctly
- ✅ JSON parse failure handled with fallback defaults (try/catch in both routes)
- ⚠️ `toTextStreamResponse()` used (not `toDataStreamResponse()`): see Check 2 POST /api/analyse

---

## Check 4: Workflow Implementation

**Status: ✅ PASS**

- ✅ 6 steps tracked with correct step labels and status values
- ✅ All step statuses (`started`, `fetching`, `analysing`, `extracting`, `categorising`, `complete`) are valid per schema
- ✅ Idempotency: UPSERT with `onConflict: 'workflow_run_id'`; early-return if `status='complete'`
- ✅ Error catch updates `workflow_runs.status='error'`, `workflow_runs.error=message`, `workflow_runs.completed_at=now()`
- ✅ Error catch also updates `submissions.status='error'`, `submissions.error_message=message`
- ✅ `completed_at` set on both success and error paths

---

## Check 5: Frontend Completeness

**Status: ⚠️ PARTIAL PASS — 3 issues**

### Components Present
- ✅ `UrlForm.tsx` — input, validation, loading state, Enter key support
- ✅ `StreamingResult.tsx` — status badge, streaming text with cursor, key insights
- ✅ `DeepAnalysisCard.tsx` — categories, sentiment, entities, skeleton state
- ✅ `Dashboard/DashboardCard.tsx` — title, URL, status badge, category chips, date, link
- ✅ `Dashboard/FilterBar.tsx` — All chip + category chips, active state
- ✅ `ui/StatusBadge.tsx`, `ui/CategoryChip.tsx`, `ui/SentimentBadge.tsx`

### Issues

❌ **CRITICAL (consequence of Check 2 bug): DeepAnalysisCard never populates on home page.**
- `useDeepAnalysisPoll` receives `submissionId` from `useAnalyse`, but `submissionId` is never set in the hook's success path (no way to receive it from text stream)
- `submissionId` stays `null` → `useDeepAnalysisPoll` never starts polling → DeepAnalysisCard stays hidden
- Deep Analysis works correctly on the `/submission/[id]` detail page (fetches directly)

❌ **Missing: `DeepAnalysisCard` has no `error` prop.**
- Spec AC-5.7: "If the deep analysis workflow errors, the card shows 'Deep analysis unavailable' with the error message from `workflow_runs.error`"
- Component signature: `{ data: DeepAnalysis | null, loading: boolean }` — no `error` parameter
- Error state from workflow is never surfaced in the UI

⚠️ **FilterBar uses hardcoded category list, not dynamic from DB.**
- Spec AC-8.1: "populated with all distinct category values present in `deep_analysis.categories`"
- Implementation: hardcoded array of 10 fixed categories
- Categories not in the hardcoded list (if Claude returns different values) won't appear in filter

⚠️ **Minor — DashboardCard date format:** Uses `toLocaleDateString()` (locale-dependent). Spec requires "DD MMM YYYY" format.

⚠️ **Minor — UrlForm placeholder text:** Shows "Enter a URL to analyse..." vs spec "https://example.com/article".

⚠️ **SubmissionContext created but unused.** `page.tsx` uses `useAnalyse` directly; the context is never consumed. Dead code but not harmful.

### Streaming Display
- ✅ Text streams progressively with blinking cursor
- ✅ After completion, JSON parsed to extract `summary` and `key_insights`
- ✅ Key insights section appears after streaming completes
- ✅ Status progresses visually (pending → analysing → complete)

### Category Filtering
- ✅ Chip selection works (client-side filtering)
- ❌ Not server-side (see Check 2)

### Detail Page
- ✅ `/submission/[id]` renders full detail
- ✅ Back to dashboard link
- ✅ Title, URL, status, date
- ✅ Full summary + key insights
- ✅ DeepAnalysisCard (no loading state needed here)
- ✅ Workflow status section
- ✅ 404 error state

---

## Check 6: Build Verification

**Status: ✅ PASS**

```
✓ Compiled successfully
✓ Linting and checking validity of types
✓ Generating static pages (8/8)
```

All routes compiled. No TypeScript errors. No lint errors.

---

## Check 7: TypeScript Types

**Status: ✅ PASS**

All interfaces in `src/types/index.ts` match DB schema column names and types exactly:
- `Submission`, `AiSummary`, `DeepAnalysis`, `WorkflowRun`, `AiUsageLog` — all columns present, correct nullability
- `SubmissionStatus`, `WorkflowStatus`, `Sentiment` union types match DB CHECK constraints
- `SubmissionsResponse`, `SubmissionDetailResponse` — match API response shapes
- TypeScript build confirms zero type errors

---

## Issues Summary

### 🔴 Critical (must fix before deployment)

| # | File | Issue | Spec Reference |
|---|------|-------|---------------|
| C1 | `src/app/api/analyse/route.ts` + `src/hooks/useAnalyse.ts` | `submissionId` never returned to client from streaming response. `useDeepAnalysisPoll` never fires on home page for new analyses. DeepAnalysisCard on home page is permanently broken for live results. | AC-5.1, AC-5.6 |
| C2 | `src/app/api/submissions/route.ts` | Category filter is client-side only. All rows fetched then filtered in JS. Incorrect `total` count when category filter active. GIN index unused. | AC-8.7, US-8 |

### 🟡 Medium (significant spec gaps)

| # | File | Issue | Spec Reference |
|---|------|-------|---------------|
| M1 | `src/components/DeepAnalysisCard.tsx` | No `error` prop — cannot show "Deep analysis unavailable" state | AC-5.7 |
| M2 | `src/components/Dashboard/FilterBar.tsx` | Hardcoded category list vs. dynamic from DB | AC-8.1 |
| M3 | `tests/` | **No test files exist.** Plan required unit (Vitest), integration, and E2E (Cypress) suites. | PLAN_JOINT §15 |

### 🟢 Minor (low impact)

| # | File | Issue |
|---|------|-------|
| m1 | `src/app/api/submissions/[id]/route.ts` | Multiple queries instead of single LEFT JOIN; 404 returned on any DB error |
| m2 | `src/components/Dashboard/DashboardCard.tsx` | Date rendered via `toLocaleDateString()` not "DD MMM YYYY" |
| m3 | `src/components/UrlForm.tsx` | Placeholder text differs from spec |
| m4 | `src/context/SubmissionContext.tsx` | Created but never consumed — dead code |
| m5 | `package.json` | `uuid` package absent (plan listed as dependency; not used — `workflowRunId` built with template string instead) |

---

## Recommended Fixes for Critical Issues

### Fix C1 — Return submissionId to client

Switch to `toDataStreamResponse()` and send submissionId as a data event, OR embed it in a response header:

**Option A — Data stream (aligns with PLAN_JOINT):**
```typescript
// In route.ts: replace toTextStreamResponse with:
return result.toDataStreamResponse({
  headers: { 'X-Submission-Id': submissionId }
});
```

**Option B — Custom header (simpler, no client-side parse change):**
```typescript
// In route.ts:
const streamResponse = result.toTextStreamResponse();
const headers = new Headers(streamResponse.headers);
headers.set('X-Submission-Id', submissionId);
return new Response(streamResponse.body, { headers, status: streamResponse.status });
```

```typescript
// In useAnalyse.ts, after fetch():
const returnedId = response.headers.get('X-Submission-Id');
if (returnedId) setSubmissionId(returnedId);
```

### Fix C2 — Server-side category filter

```typescript
// In submissions/route.ts — pass category to Supabase:
let query = supabase
  .from('submissions')
  .select('id, url, title, status, created_at, deep_analysis(categories, sentiment, sentiment_confidence)');

if (category) {
  query = query.filter('deep_analysis.categories', 'cs', `{${category}}`);
  // or use .rpc() for GIN: supabase.rpc('filter_by_category', { cat: category })
}

// Separate count query also needs category filter
```

---

## Verdict

**NEEDS_FIXES**

Two critical bugs prevent the app from working as specified. The streaming analysis pipeline works, the build is clean, and column names are correct — but the DeepAnalysisCard on the home page will never populate for new submissions (C1) and the category filter is non-functional at scale (C2). Fix C1 and C2, add the `error` prop to `DeepAnalysisCard` (M1), and the app will be deployable. Tests (M3) should also be added per the pipeline standard.
