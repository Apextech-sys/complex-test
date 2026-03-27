# Implementation Plan – OPENAI

This document is the detailed build plan for the **URL Content Analyser** (complex-test) that a Tech Lead can execute end-to-end.  It is strictly aligned with SPEC.md, SCHEMA_REPORT.md and all ADRs.  All table/column names appear verbatim from SCHEMA_REPORT.md.

---

## 1. Target File / Directory Structure

```
root
├── .env.example
├── next.config.mjs
├── package.json
├── tsconfig.json
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── globals.css
│   │   ├── page.tsx                    # Home (form + dashboard)
│   │   ├── submission/
│   │   │   └── [id]/page.tsx           # Detail page
│   │   └── api/
│   │       ├── analyse/route.ts        # POST – streamText
│   │       ├── workflow/route.ts       # POST – deep analysis
│   │       ├── submissions/route.ts    # GET – dashboard list
│   │       └── submissions/[id]/route.ts # GET – detail fetch
│   ├── components/
│   │   ├── UrlForm.tsx
│   │   ├── StreamingResult.tsx
│   │   ├── DeepAnalysisCard.tsx
│   │   ├── Dashboard/
│   │   │   ├── DashboardCard.tsx
│   │   │   └── FilterBar.tsx
│   │   └── ui/
│   │       ├── StatusBadge.tsx
│   │       ├── CategoryChip.tsx
│   │       └── SentimentBadge.tsx
│   ├── hooks/
│   │   ├── useAnalyse.ts               # streamText + polling hook
│   │   └── useDeepAnalysisPoll.ts      # detail-page poller
│   ├── lib/
│   │   ├── supabase.ts
│   │   └── utils.ts                    # stripHtml, isValidUrl, etc.
│   ├── constants/
│   │   └── prompts.ts
│   └── types/
│       └── api.ts                      # shared request/response TS types
└── tests/
    ├── unit/
    │   └── utils.test.ts
    ├── integration/
    │   ├── analyse-route.test.ts
    │   └── workflow-route.test.ts
    └── e2e/
        └── analyse.cy.ts              # Cypress E2E
```

---

## 2. Implementation Order (dependency-driven)

1. **Project bootstrap**
   - Initialise Next.js 14 App Router, TypeScript, TailwindCSS.
   - Add Supabase URL/key, Anthropic key to `.env.example`.
2. **Shared foundations**
   - `lib/supabase.ts`, `lib/utils.ts`, `constants/prompts.ts`, `types/api.ts` (enables compile-time sharing).
3. **Database integration smoke test**
   - Write a script in `tests/integration/db-connection.test.ts` that selects `uid` from `submissions`; run with Vitest to ensure Supabase credentials work.
4. **/api/analyse route** (streaming path) – blocks client work until working.
5. **hooks/useAnalyse.ts** – consumes streaming endpoint; console-logs tokens initially.
6. **UrlForm.tsx + minimal StreamingResult.tsx** – manual test that user sees live stream text.
7. **/api/workflow route** – deep analysis path.  Use Postman to POST sample submission ID.
8. **DeepAnalysisCard.tsx + hooks/useDeepAnalysisPoll.ts**.
9. **GET /api/submissions & submissions/[id] routes**.
10. **DashboardCard, FilterBar components** – rely on previous endpoints.
11. **Page components (home + detail)** – compose finished UI.
12. **Styling & accessibility polish** (tailwind classes, focus rings).
13. **Unit tests (utils), integration tests (routes), Cypress E2E**.
14. **CI setup (GitHub Actions)** to run `npm run test` + Cypress component tests.
15. **Vercel deployment configuration** – set env vars, verify route timeouts.

---

## 3. NPM Dependency List

(Exact versions at time of writing 2026-03-27)

```
"next": "14.2.3",
"react": "18.3.0",
"react-dom": "18.3.0",
"typescript": "5.4.2",
"tailwindcss": "3.4.4",
"clsx": "2.1.0",
"ai": "^3.0.2",
"@ai-sdk/anthropic": "^0.14.0",
"@supabase/supabase-js": "2.39.5",
"zod": "3.22.4",          # runtime schema validation
"uuid": "9.0.1",          # generate workflowRunId fallback
"vitest": "1.4.0",        # unit/integration tests
"supertest": "6.4.2",     # route tests
"cypress": "13.7.3",      # E2E
"@testing-library/react": "14.0.0"
```

Dev dependencies only where obvious (vitest, cypress, testing-library).

---

## 4. API Route Specifications (App Router)

All responses are `application/json` unless streaming noted.

### 4.1 POST /api/analyse/route.ts

Request body (Zod schema `AnalyseRequest`):
```ts
interface AnalyseRequest { url: string }
```

Successful response: **Server-Sent Events** stream produced by `result.toDataStreamResponse()` from Vercel AI SDK.

Key Supabase interactions (exact columns):
- `INSERT INTO submissions(url,status) VALUES ($url,'pending') RETURNING id`.
- Later `UPDATE submissions SET status='fetching'` then `'analysing'` then `'complete' | 'error'`.
- `INSERT INTO ai_summaries(submission_id,summary,key_insights,model_used)`.
- `INSERT INTO ai_usage_log(submission_id,endpoint,model,prompt_tokens,completion_tokens,total_tokens,latency_ms)`.

Errors & status codes exactly as table in SPEC.md §5.

### 4.2 POST /api/workflow/route.ts

Request body (`WorkflowRequest`):
```ts
interface WorkflowRequest {
  submissionId: string; // uuid
  workflowRunId: string;
}
```

Responses: `{ success: true }` or `{ error: string }`.  Status codes 200|400|404|500.

DB queries – see BACKEND_ARCHITECTURE.md steps 1-6.  Every update references columns: `workflow_runs.workflow_run_id`, `workflow_runs.status`, etc.

### 4.3 GET /api/submissions/route.ts

Query params: `category?: string`, `limit?: number`, `offset?: number`.

Types:
```ts
interface SubmissionsResponse {
  submissions: Array<{
    id: string;
    url: string;
    title: string | null;
    status: 'pending'|'fetching'|'analysing'|'complete'|'error';
    created_at: string;
    categories: string[] | null;
    sentiment: string | null;
    sentiment_confidence: number | null;
  }>;
  total: number;
  limit: number;
  offset: number;
}
```

SQL uses JOIN + `= ANY(deep_analysis.categories)`.

### 4.4 GET /api/submissions/[id]/route.ts

Path param `id` must match `/^[0-9a-f-]{36}$/i` else 400.

Returns `SubmissionDetailResponse` matching BACKEND_ARCHITECTURE.md.

404 when no row.

---

## 5. React Component Architecture

### 5.1 UrlForm.tsx
Props: `{ onSubmit(url:string): void }`
State via `useState<string>('')` for input; local validation.
Key behaviours: disable button when invalid/in-flight; call `onSubmit`.

### 5.2 StreamingResult.tsx
Props:
```ts
interface StreamingResultProps {
  submissionId: string;
  status: SubmissionStatus; // union from DB
  summaryText: string;
  keyInsights: string[];
  onStreamStatusChange(status: SubmissionStatus): void;
}
```
State: none; purely controlled.  Shows `StatusBadge`, streamed text with cursor, list of insights, includes `DeepAnalysisCard` child.

### 5.3 DeepAnalysisCard.tsx
Props:
```ts
interface DeepAnalysisCardProps {
  data: DeepAnalysisRow | null; // deep_analysis JOIN shape
  loading: boolean;
  error: string | null;
}
```
Renders skeleton, error, or full categories/sentiment/entities with `CategoryChip` & `SentimentBadge`.

### 5.4 Dashboard Components
- `DashboardCard` – props same fields as GET /api/submissions row.
- `FilterBar` – props `{ categories: string[]; active: string|null; onSelect(c:string|null):void }`.

State management: **Client components use React context** `SubmissionContext` to share active submission across UrlForm & StreamingResult.

No Redux; local state + context + SWR for GET endpoints.

---

## 6. Streaming Implementation Details

1. In `useAnalyse` hook:
   - POST to `/api/analyse` → get `ReadableStream`.
   - Use `reader.read()` loop.
   - Parse Vercel AI SDK data lines that start with `0:`; append to `summaryText` state.
   - Broadcast progress via `onStreamStatusChange('analysing')`.
2. When `reader` done → extract last JSON blob for key insights; update state; status → `'complete'`.
3. Save returned `submissionId` (from first INSERT response header) to context for polling.
4. Start `useDeepAnalysisPoll` (3-second interval) until `deep_analysis` exists.

Cursor effect: CSS animation on `::after` pseudo element while streaming flag true.

---

## 7. Workflow Implementation Steps (per submission)

1. `/api/analyse` sets `status = 'pending'` row.
2. Fetch URL, update `status='fetching'`.
3. Begin Claude stream ⇒ `status='analysing'`.
4. OnFinish handler:
   - Insert `ai_summaries`, `ai_usage_log`, `status='complete'`.
   - Fire POST `/api/workflow` with `workflowRunId`.
5. `/api/workflow` steps 1-6 (see BACKEND_ARCHITECTURE.md) updating `workflow_runs` table throughout.
6. On completion, upserts into `deep_analysis`; may also update `submissions.status` again to ensure `complete`.

---

## 8. Content Fetching Strategy

Use `node-fetch` (built-in) inside route.  Steps identical to AI_ARCHITECTURE.md 3.2.
- Timeout 10 s (`AbortSignal.timeout(10_000)`).
- Regex strip HTML, truncate 10 000 chars.
- Extract title via `<title>` regex.  Fallback title = URL host.

---

## 9. Dashboard Category Filtering Implementation

Client:
- Upon mount call `GET /api/submissions?category=<qs>`.
- `FilterBar` chips list generated from distinct categories returned in first page (or pre-computed by a `GET /api/categories` if scaling later).
- Selecting chip triggers router push with `?category=selected` using `useRouter().replace()`.

Server:
- SQL WHERE clause `($1::text IS NULL OR $1 = ANY(da.categories))` leverages GIN index `idx_deep_analysis_categories`.

Pagination: `limit` & `offset` query params, default 20.

---

## 10. Environment Variables (complete list)

```
# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://fgajpdyyjzbumkdcpqpm.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<from Schema Report>

# Anthropic
ANTHROPIC_API_KEY=sk-ant-...

# App
NEXT_PUBLIC_APP_URL=https://complex-test.vercel.app
```

`.env.example` must include placeholders for each.

---

## 11. Testing Strategy

1. **Unit tests** (Vitest)
   - `lib/utils.stripHtml` for edge cases.
   - Prompt builders in `prompts.ts` snapshot-tested.
2. **Integration tests** (Vitest + Supertest)
   - POST `/api/analyse` with mocked fetch + mocked AI SDK (use vi.mock) to assert DB rows written & statuses.
   - POST `/api/workflow` similarly mocked.
3. **E2E tests** (Cypress)
   - User submits URL, sees streaming text within 3 s, sees deep analysis card populate.
   - Dashboard filter chips filter list.
4. **Regression**
   - After every schema change run integration suite in CI.
5. **Load test**
   - (Optional) k6 script hitting `/api/analyse` 20 rpm to observe Supabase RPS limits.

Test files placed under `tests/` directories as shown in structure.

---

## 12. Known Risks / Edge Cases

1. **Claude JSON malformation** – mitigated by try/catch & safe defaults but could hide data.
2. **Large HTML pages (>1 MB)** – truncated; may lose context for analysis quality.
3. **Slow external sites** – 10 s timeout might drop legitimate pages; consider retry with 20 s in future.
4. **Spam / harmful URLs** – no sanitisation; could fetch malicious content.  Future: add domain allowlist or antivirus scan.
5. **Supabase downtime** – all API routes would 500; consider queue + retry pattern later.
6. **Rate limits (Claude 429)** – basic backoff implemented; heavy traffic might still exhaust quota.
7. **Workflow long-running** – 5-min Vercel limit might be hit with huge content + Claude latency.
8. **Dashboard query performance** – `LEFT JOIN` + `ORDER BY created_at DESC` on large table; add index `idx_submissions_created_at` (already exists).
9. **Unauthenticated abuse** – open POST could be spammed; out-of-scope v1.

---

PLANNER_OPENAI_APPROVED