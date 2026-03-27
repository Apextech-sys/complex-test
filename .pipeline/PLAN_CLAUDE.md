# PLAN_CLAUDE.md — complex-test Implementation Plan
**Planner:** Claude (planner-claude)
**Date:** 2026-03-27
**Project:** Apextech-sys/complex-test — AI-Powered URL Content Analyser

---

## 1. Complete File Structure

```
complex-test/
├── .env.local                                  # Environment variables (never committed)
├── .env.example                                # Template for env vars
├── .gitignore
├── next.config.ts                              # Next.js config (maxDuration exports)
├── tailwind.config.ts                          # Tailwind CSS configuration
├── postcss.config.js                           # PostCSS for Tailwind
├── tsconfig.json                               # TypeScript config
├── package.json
│
├── src/
│   ├── app/
│   │   ├── layout.tsx                          # Root layout (Tailwind globals)
│   │   ├── globals.css                         # Tailwind directives
│   │   ├── page.tsx                            # Home page: form + results + dashboard
│   │   │
│   │   ├── submission/
│   │   │   └── [id]/
│   │   │       └── page.tsx                    # Detail page for single submission
│   │   │
│   │   └── api/
│   │       ├── analyse/
│   │       │   └── route.ts                    # POST /api/analyse — streamText
│   │       ├── workflow/
│   │       │   └── route.ts                    # POST /api/workflow — generateText, 6 steps
│   │       └── submissions/
│   │           ├── route.ts                    # GET /api/submissions (with ?category)
│   │           └── [id]/
│   │               └── route.ts                # GET /api/submissions/[id]
│   │
│   ├── components/
│   │   ├── UrlForm.tsx                         # URL input + submit button + validation
│   │   ├── StreamingResult.tsx                 # Live streaming text display + status
│   │   ├── AnalysisCard.tsx                    # Sentiment/categories/entities display
│   │   ├── SubmissionList.tsx                  # Dashboard grid of past submissions
│   │   └── FilterBar.tsx                       # Category chip filter
│   │
│   ├── hooks/
│   │   ├── useAnalyse.ts                       # Streaming fetch + state management
│   │   └── useSubmissions.ts                   # Dashboard data fetching + filtering
│   │
│   ├── lib/
│   │   └── supabase.ts                         # Shared Supabase client singleton
│   │
│   ├── constants/
│   │   └── prompts.ts                          # SUMMARY_SYSTEM_PROMPT, DEEP_ANALYSIS_SYSTEM_PROMPT
│   │
│   └── types/
│       └── index.ts                            # TypeScript interfaces for all DB shapes
│
└── __tests__/
    ├── unit/
    │   ├── urlValidation.test.ts
    │   ├── htmlStripping.test.ts
    │   └── jsonParsing.test.ts
    ├── integration/
    │   ├── api.analyse.test.ts
    │   ├── api.workflow.test.ts
    │   ├── api.submissions.test.ts
    │   └── api.submissions-id.test.ts
    └── e2e/
        └── submission-flow.test.ts
```

---

## 2. npm Packages

### Core Dependencies
```json
{
  "next": "14",
  "@supabase/supabase-js": "latest",
  "ai": "^3",
  "@ai-sdk/anthropic": "latest",
  "tailwindcss": "latest",
  "autoprefixer": "latest",
  "postcss": "latest"
}
```

### Dev Dependencies
```json
{
  "typescript": "latest",
  "@types/node": "latest",
  "@types/react": "latest",
  "@types/react-dom": "latest",
  "jest": "latest",
  "@testing-library/react": "latest",
  "@testing-library/jest-dom": "latest",
  "jest-environment-jsdom": "latest"
}
```

### Install Command
```bash
npm install next@14 @supabase/supabase-js ai @ai-sdk/anthropic tailwindcss postcss autoprefixer
npm install --save-dev typescript @types/node @types/react @types/react-dom jest @testing-library/react @testing-library/jest-dom jest-environment-jsdom
npx tailwindcss init -p
```

**Do NOT install:** `@anthropic-ai/sdk` (Vercel AI SDK handles transport).

---

## 3. Environment Variables

**File:** `.env.local`

```env
# Supabase (client + server)
NEXT_PUBLIC_SUPABASE_URL=https://fgajpdyyjzbumkdcpqpm.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZnYWpwZHl5anpidW1rZGNwcXBtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ2MTA4NzUsImV4cCI6MjA5MDE4Njg3NX0.lu-3iSmKlaqGP6eIvludZZBVIzxqPpsfkrsXX_eShQg

# Anthropic (server-side ONLY — never use NEXT_PUBLIC_ prefix)
ANTHROPIC_API_KEY=<from CREDENTIALS.md>

# App base URL (for internal workflow trigger from /api/analyse)
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

**Vercel production values:**
- `NEXT_PUBLIC_APP_URL` → `https://complex-test.vercel.app`
- `ANTHROPIC_API_KEY` → server-only, never exposed to client

---

## 4. TypeScript Types

**File:** `src/types/index.ts`

```typescript
export type SubmissionStatus = 'pending' | 'fetching' | 'analysing' | 'complete' | 'error';
export type WorkflowStatus = 'started' | 'fetching' | 'analysing' | 'categorising' | 'extracting' | 'complete' | 'error';
export type Sentiment = 'positive' | 'negative' | 'neutral' | 'mixed';

export interface Submission {
  id: string;
  url: string;
  title: string | null;
  content: string | null;
  status: SubmissionStatus;
  error_message: string | null;
  created_at: string;
}

export interface AiSummary {
  id: string;
  submission_id: string;
  summary: string | null;
  key_insights: string[] | null;
  model_used: string | null;
  created_at: string;
}

export interface DeepAnalysis {
  id: string;
  submission_id: string;
  categories: string[] | null;
  sentiment: Sentiment | null;
  sentiment_confidence: number | null;
  entities: {
    people: string[];
    companies: string[];
    technologies: string[];
  } | null;
  model_used: string | null;
  created_at: string;
}

export interface WorkflowRun {
  id: string;
  workflow_run_id: string;
  submission_id: string;
  status: WorkflowStatus;
  step: string | null;
  error: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface AiUsageLog {
  id: string;
  submission_id: string;
  endpoint: string | null;
  model: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  latency_ms: number | null;
  created_at: string;
}

// API Response shapes
export interface SubmissionListItem {
  id: string;
  url: string;
  title: string | null;
  status: SubmissionStatus;
  created_at: string;
  categories: string[] | null;
  sentiment: Sentiment | null;
  sentiment_confidence: number | null;
}

export interface SubmissionDetailResponse {
  submission: Submission;
  summary: AiSummary | null;
  deep_analysis: DeepAnalysis | null;
  workflow_run: WorkflowRun | null;
}
```

---

## 5. Implementation Order (Dependency-Based)

### Phase 1: Foundation
1. `package.json` + install dependencies
2. `tsconfig.json`, `tailwind.config.ts`, `postcss.config.js`, `next.config.ts`
3. `src/types/index.ts` — all TypeScript interfaces
4. `src/lib/supabase.ts` — Supabase client singleton
5. `src/constants/prompts.ts` — SUMMARY_SYSTEM_PROMPT + DEEP_ANALYSIS_SYSTEM_PROMPT
6. `src/app/globals.css` + `src/app/layout.tsx`

### Phase 2: API Routes (server, no UI dependency)
7. `src/app/api/submissions/route.ts` — GET /api/submissions (no AI dependency)
8. `src/app/api/submissions/[id]/route.ts` — GET /api/submissions/[id]
9. `src/app/api/workflow/route.ts` — POST /api/workflow (6-step workflow)
10. `src/app/api/analyse/route.ts` — POST /api/analyse (streamText; depends on workflow route existing)

### Phase 3: Hooks (depends on API routes)
11. `src/hooks/useAnalyse.ts` — streaming fetch + submission tracking
12. `src/hooks/useSubmissions.ts` — dashboard data + category filtering

### Phase 4: Components (depends on types + hooks)
13. `src/components/FilterBar.tsx` — category chip group
14. `src/components/AnalysisCard.tsx` — deep analysis display
15. `src/components/SubmissionList.tsx` — dashboard grid (depends on FilterBar)
16. `src/components/StreamingResult.tsx` — live streaming display (depends on AnalysisCard)
17. `src/components/UrlForm.tsx` — URL input + validation

### Phase 5: Pages (depends on all components + hooks)
18. `src/app/page.tsx` — home page (UrlForm + StreamingResult + SubmissionList)
19. `src/app/submission/[id]/page.tsx` — detail page

### Phase 6: Tests
20. Unit tests, integration tests, E2E tests

---

## 6. API Routes: Detailed Specification

### POST /api/analyse
**File:** `src/app/api/analyse/route.ts`
**Export:** `export const maxDuration = 60;`

**Flow:**
1. Validate `url` (required, must match `/^https?:\/\//i`)
2. INSERT `submissions` (`url`, `status: 'pending'`) → get `submission_id`
3. UPDATE `submissions` SET `status = 'fetching'`
4. `fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; URLAnalyser/1.0)', 'Accept': 'text/html' }, redirect: 'follow' })`
5. Check response.ok; extract `<title>` tag; strip HTML tags (remove `<script>`, `<style>`, all tags); collapse whitespace; truncate to 10,000 chars
6. UPDATE `submissions` SET `title`, `content`, `status = 'analysing'`
7. `streamText({ model: anthropic('claude-sonnet-4-5'), system: SUMMARY_SYSTEM_PROMPT, messages: [{ role: 'user', content: pageContent }], onFinish: ... })`
8. In `onFinish`: parse JSON → extract `summary` + `key_insights`; INSERT `ai_summaries`; INSERT `ai_usage_log`; UPDATE `submissions` SET `status = 'complete'`; fire-and-forget POST to `/api/workflow`
9. `return result.toDataStreamResponse()`

**Error handling:**
- Missing `url` → 400 `{ error: 'url is required' }`
- Invalid URL format → 400 `{ error: 'Invalid URL format' }`
- Non-2xx fetch → UPDATE status='error'; 422 `{ error: 'Failed to fetch URL: HTTP <code>' }`
- Network/DNS failure → UPDATE status='error'; 503 `{ error: 'URL unreachable: <reason>' }`
- Claude error → UPDATE status='error'; 500 `{ error: 'AI analysis failed' }`

---

### POST /api/workflow
**File:** `src/app/api/workflow/route.ts`
**Export:** `export const maxDuration = 300;` (5 min Vercel Pro)

**6-Step Flow:**

| Step | Label | workflow_runs.status | workflow_runs.step | DB Action |
|------|-------|---------------------|-------------------|-----------|
| 1 | record-start | `'started'` | `'record-start'` | UPSERT `workflow_runs` ON CONFLICT (workflow_run_id) DO UPDATE; bail if status='complete' |
| 2 | fetch-content | `'fetching'` | `'fetch-content'` | SELECT `submissions`(id, url, content); fetch URL if content IS NULL; UPDATE `submissions` SET title, content |
| 3 | analyse-sentiment | `'analysing'` | `'analyse-sentiment'` | `generateText` → parse JSON → extract sentiment, sentiment_confidence, categories; fallback on parse error |
| 4 | extract-entities | `'extracting'` | `'extract-entities'` | `generateText` → parse JSON → extract people/companies/technologies; fallback to empty arrays |
| 5 | store-results | `'categorising'` | `'store-results'` | UPSERT `deep_analysis` ON CONFLICT (submission_id); INSERT 2 rows `ai_usage_log` |
| 6 | complete | `'complete'` | `'complete'` | UPDATE `submissions` SET status='complete'; UPDATE `workflow_runs` SET status='complete', completed_at=now() |

**Idempotency:** Check `workflow_runs` WHERE `workflow_run_id = ?`; if status='complete' return 200 immediately. Use `ON CONFLICT` upserts throughout.

**Error handling:** Wrap all steps in try/catch; UPDATE `workflow_runs` SET status='error', error=message, completed_at=now(); UPDATE `submissions` SET status='error', error_message=message; return 500.

---

### GET /api/submissions
**File:** `src/app/api/submissions/route.ts`

**Query params:** `category` (string), `limit` (int, default 20, max 100), `offset` (int, default 0)

**SQL:** Single LEFT JOIN — `submissions s LEFT JOIN deep_analysis da ON da.submission_id = s.id`

**Category filter:** `WHERE $category = ANY(da.categories)` — uses GIN index `idx_deep_analysis_categories`

**Response:**
```json
{
  "submissions": [...],
  "total": 42,
  "limit": 20,
  "offset": 0
}
```

**No N+1 queries:** Single JOIN query returns all required fields. Separate COUNT query for total.

---

### GET /api/submissions/[id]
**File:** `src/app/api/submissions/[id]/route.ts`

**UUID validation:** `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i` → 400 if invalid

**SQL:** Single query with LEFT JOINs:
```sql
SELECT s.*, 
  ais.id AS summary_id, ais.summary, ais.key_insights, ais.model_used AS summary_model_used, ais.created_at AS summary_created_at,
  da.id AS da_id, da.categories, da.sentiment, da.sentiment_confidence, da.entities, da.model_used AS da_model_used, da.created_at AS da_created_at,
  wr.id AS wr_id, wr.workflow_run_id, wr.status AS wr_status, wr.step AS wr_step, wr.error AS wr_error, wr.started_at, wr.completed_at
FROM submissions s
LEFT JOIN ai_summaries ais ON ais.submission_id = s.id
LEFT JOIN deep_analysis da ON da.submission_id = s.id
LEFT JOIN workflow_runs wr ON wr.submission_id = s.id
WHERE s.id = $1::uuid LIMIT 1
```

**404:** `{ error: 'Submission not found' }` when no row found.

---

## 7. Component Specifications

### UrlForm (`src/components/UrlForm.tsx`)
- Props: `onSubmit(url: string): void`, `isLoading: boolean`
- State: `inputValue: string`, `validationError: string | null`
- Validation: empty/whitespace → disable button; invalid URL → inline red error message
- Submit on Enter key or button click
- Button: "Analyse" (idle) / spinner + "Analysing…" (loading) / disabled when empty or loading
- Tailwind classes: `focus:ring-2 focus:ring-blue-500`, primary blue button

### StreamingResult (`src/components/StreamingResult.tsx`)
- Props: `status: SubmissionStatus`, `summaryText: string`, `keyInsights: string[]`, `deepAnalysis: DeepAnalysis | null`, `isStreaming: boolean`, `error: string | null`
- Sections rendered in order:
  1. **Status bar** — pill badge with human-readable label and colour (pending=grey, fetching=blue, analysing=purple, complete=green, error=red)
  2. **Summary section** — progressive text + blinking cursor while `isStreaming`
  3. **Key Insights** — fades in after `isStreaming` false; bulleted list; "No key insights could be extracted." if empty
  4. **AnalysisCard** — skeleton if deepAnalysis null + status not error; full card if populated; error state if workflow errored
- Loading state: "Fetching page content…" skeleton during fetching phase

### AnalysisCard (`src/components/AnalysisCard.tsx`)
- Props: `deepAnalysis: DeepAnalysis | null`, `workflowStatus: WorkflowStatus | null`, `workflowError: string | null`
- Skeleton state: when `deepAnalysis` is null and `workflowStatus` not 'error' → shimmer blocks
- Error state: when `workflowStatus === 'error'` → red-tinted card with error message
- Full card:
  - **Categories row:** pills/chips per `deep_analysis.categories[]`; colour by domain (technology=blue, business=green, science=teal, politics=orange, health=pink)
  - **Sentiment row:** colour-coded badge (positive=green, negative=red, neutral=grey, mixed=yellow) + confidence `(deep_analysis.sentiment_confidence * 100).toFixed(0)%`
  - **Entities section:** three columns — People, Companies, Technologies from `deep_analysis.entities` JSONB; "None identified" if empty array

### SubmissionList (`src/components/SubmissionList.tsx`)
- Props: `submissions: SubmissionListItem[]`, `total: number`, `isLoading: boolean`, `onLoadMore(): void`
- Responsive card grid: 1 col mobile, 2 col tablet, 3 col desktop
- Each card:
  - `submissions.title` (2-line ellipsis overflow)
  - URL truncated at 60 chars
  - Status badge (same colour scheme as StreamingResult)
  - Category chips from `deep_analysis.categories` (max 3 shown; "+ N more" if overflow)
  - Date formatted "DD MMM YYYY" from `submissions.created_at`
  - Full card is a link to `/submission/[id]`
- Empty state: "No analyses yet. Enter a URL above to get started."
- Pagination: "Load more" button if `submissions.length < total`

### FilterBar (`src/components/FilterBar.tsx`)
- Props: `categories: string[]`, `activeCategory: string | null`, `onSelect(category: string | null): void`
- "All" chip always first; active by default
- One chip per distinct category
- Active chip: filled background + white text; inactive: outlined border
- Selecting updates URL query string `?category=<value>` (Next.js `router.push`)
- Hidden if no `deep_analysis` entries exist (all categories are null)

---

## 8. Hooks

### useAnalyse (`src/hooks/useAnalyse.ts`)

```typescript
// State managed:
// submissionId, status, summaryText, keyInsights, deepAnalysis, isStreaming, error

async function analyseUrl(url: string) {
  // 1. POST /api/analyse → stream response
  // 2. Parse Vercel AI SDK stream format (lines starting with '0:' are text tokens)
  // 3. Accumulate summaryText token-by-token for real-time display
  // 4. On stream end: parse final JSON for key_insights
  // 5. Poll GET /api/submissions/[id] every 3s for deepAnalysis
  // 6. Stop polling when deep_analysis populated
}
```

**Stream parsing — Vercel AI SDK data stream format:**
```typescript
const reader = response.body.getReader();
const decoder = new TextDecoder();
let buffer = '';

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  const lines = buffer.split('\n');
  buffer = lines.pop() ?? ''; // Keep incomplete line in buffer
  for (const line of lines) {
    if (line.startsWith('0:')) {
      // Text token
      const token = JSON.parse(line.slice(2));
      setSummaryText(prev => prev + token);
    }
  }
}
```

**Polling for deep analysis:**
```typescript
useEffect(() => {
  if (status !== 'complete' || !submissionId || deepAnalysis) return;
  const interval = setInterval(async () => {
    const res = await fetch(`/api/submissions/${submissionId}`);
    const data: SubmissionDetailResponse = await res.json();
    if (data.deep_analysis) {
      setDeepAnalysis(data.deep_analysis);
      clearInterval(interval);
    }
  }, 3000);
  return () => clearInterval(interval);
}, [status, submissionId, deepAnalysis]);
```

### useSubmissions (`src/hooks/useSubmissions.ts`)
- Fetches GET /api/submissions with optional `?category=` query param
- Manages: `submissions`, `total`, `isLoading`, `activeCategory`, `offset`
- `loadMore()` increments offset and appends results
- Re-fetches on `activeCategory` change

---

## 9. Streaming: streamText → toDataStreamResponse → Client

**Server side (route.ts):**
```typescript
const result = streamText({ model: anthropic('claude-sonnet-4-5'), ... });
return result.toDataStreamResponse();
// Sends Server-Sent Events with 'text/event-stream' content type
// Each text token is sent as: 0:"<token_text>"\n
// Finish event includes usage metadata
```

**Client side (useAnalyse.ts):**
```typescript
const response = await fetch('/api/analyse', { method: 'POST', ... });
const reader = response.body!.getReader();
const decoder = new TextDecoder();
// Parse lines starting with '0:' — these are text tokens
// JSON.parse(line.slice(2)) yields the token string
```

**Key notes:**
- `toDataStreamResponse()` handles SSE format automatically
- No need for EventSource API — ReadableStream is sufficient
- Buffer incomplete lines across chunks to avoid parse errors
- `onFinish` callback fires server-side after full text generated

---

## 10. Workflow: 6-Step Sequence

```
Step 1: record-start
  → UPSERT workflow_runs (workflow_run_id, submission_id, status='started', step='record-start')
  → Idempotency: if existing.status='complete', return 200 immediately

Step 2: fetch-content
  → UPDATE workflow_runs SET status='fetching', step='fetch-content'
  → SELECT submissions (id, url, content)
  → If content IS NULL: fetch(url, timeout=30s) → strip HTML → truncate 10k
  → UPDATE submissions SET title, content WHERE content IS NULL (safe upsert)

Step 3: analyse-sentiment
  → UPDATE workflow_runs SET status='analysing', step='analyse-sentiment'
  → generateText(SENTIMENT_PROMPT + content)
  → Parse JSON: { sentiment, sentiment_confidence, categories }
  → Fallback: { 'neutral', 0.50, ['other'] }

Step 4: extract-entities
  → UPDATE workflow_runs SET status='extracting', step='extract-entities'
  → generateText(ENTITY_PROMPT + content)
  → Parse JSON: { people[], companies[], technologies[] }
  → Fallback: { people:[], companies:[], technologies:[] }

Step 5: store-results
  → UPDATE workflow_runs SET status='categorising', step='store-results'
  → UPSERT deep_analysis ON CONFLICT (submission_id) DO UPDATE
    Columns: submission_id, categories, sentiment, sentiment_confidence, entities, model_used
  → INSERT ai_usage_log ×2 (one for sentiment call, one for entity call)
    Columns: submission_id, endpoint, model, prompt_tokens, completion_tokens, total_tokens, latency_ms

Step 6: complete
  → UPDATE submissions SET status='complete'
  → UPDATE workflow_runs SET status='complete', step='complete', completed_at=now()
```

---

## 11. Content Fetching Logic

**Location:** Used in both `/api/analyse` (step 3 of that flow) and `/api/workflow` step 2 (if content was not already stored).

```typescript
const controller = new AbortController();
const timeoutId = setTimeout(() => controller.abort(), 10_000); // 10s for /api/analyse
// OR AbortSignal.timeout(30_000) for /api/workflow

const response = await fetch(url, {
  signal: controller.signal,
  headers: {
    'User-Agent': 'Mozilla/5.0 (compatible; URLAnalyser/1.0)',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  },
  redirect: 'follow',
});
clearTimeout(timeoutId);

if (!response.ok) throw new Error(`HTTP ${response.status}`);

const html = await response.text();

// Extract title
const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
const pageTitle = titleMatch?.[1]?.trim() ?? url;

// Strip HTML → plain text
const pageContent = html
  .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 10_000);
```

- **Redirect handling:** `redirect: 'follow'` (default Node fetch, max 20 redirects)
- **Encoding:** Node 18+ fetch handles charset via Content-Type header automatically
- **Non-HTML:** Check `Content-Type` header; reject if not `text/html` or `text/plain`
- **Title extraction:** Regex on `<title>` tag; fallback to URL string

---

## 12. Category Filtering: SQL

```sql
-- GET /api/submissions?category=technology
SELECT
  s.id, s.url, s.title, s.status, s.created_at,
  da.categories, da.sentiment, da.sentiment_confidence
FROM submissions s
LEFT JOIN deep_analysis da ON da.submission_id = s.id
WHERE (
  $1::text IS NULL
  OR $1 = ANY(da.categories)
)
ORDER BY s.created_at DESC
LIMIT $2 OFFSET $3;
```

**GIN index used:** `idx_deep_analysis_categories` on `deep_analysis.categories`
**Operator:** `= ANY(da.categories)` — array-contains check against GIN index
**Supabase client equivalent:**
```typescript
let query = supabase
  .from('submissions')
  .select('id, url, title, status, created_at, deep_analysis(categories, sentiment, sentiment_confidence)')
  .order('created_at', { ascending: false })
  .range(offset, offset + limit - 1);

if (category) {
  query = query.contains('deep_analysis.categories', [category]);
  // OR use .rpc() with raw SQL for GIN-indexed query
}
```

> **Note:** For reliable GIN index usage, prefer a Supabase RPC function or raw SQL via `supabase.rpc()` rather than the JS client filter, which may not use the GIN index optimally.

---

## 13. Exact Column Names (from SCHEMA_REPORT.md)

### `submissions`
`id`, `url`, `title`, `content`, `status`, `error_message`, `created_at`

### `ai_summaries`
`id`, `submission_id`, `summary`, `key_insights`, `model_used`, `created_at`

### `deep_analysis`
`id`, `submission_id`, `categories`, `sentiment`, `sentiment_confidence`, `entities`, `model_used`, `created_at`

### `workflow_runs`
`id`, `workflow_run_id`, `submission_id`, `status`, `step`, `error`, `started_at`, `completed_at`

### `ai_usage_log`
`id`, `submission_id`, `endpoint`, `model`, `prompt_tokens`, `completion_tokens`, `total_tokens`, `latency_ms`, `created_at`

---

## 14. AI Prompts

**File:** `src/constants/prompts.ts`

### SUMMARY_SYSTEM_PROMPT
```
You are an expert content analyst. Analyse the following web page content and provide:
1. A concise summary (2-4 paragraphs)
2. Key insights (5-8 bullet points of the most important takeaways)

Respond with ONLY a JSON object in this exact format:
{
  "summary": "...",
  "key_insights": ["insight 1", "insight 2", ...]
}

Do not include any text before or after the JSON object.
```

### DEEP_ANALYSIS_SYSTEM_PROMPT (sentiment + categories)
```
Analyse the following web page content and return a JSON object with:
- "sentiment": one of "positive", "negative", "neutral", "mixed"
- "sentiment_confidence": a decimal between 0.00 and 1.00
- "categories": an array of 1-3 strings from: technology, business, science, politics, health, entertainment, sports, education, finance, other

Return only valid JSON. No markdown, no explanation.
```

### ENTITY_EXTRACTION_PROMPT
```
Extract named entities from the following web page content and return a JSON object with:
- "people": array of full names of people mentioned (max 10)
- "companies": array of company or organisation names mentioned (max 10)
- "technologies": array of technology names, frameworks, products, or tools mentioned (max 10)

If no entities of a type are found, return an empty array for that key.
Return only valid JSON. No markdown, no explanation.
```

---

## 15. Supabase Client

**File:** `src/lib/supabase.ts`

```typescript
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
```

- Project ID: `fgajpdyyjzbumkdcpqpm`
- Region: `eu-west-2`
- RLS: disabled on all tables (per SCHEMA_REPORT.md)
- Single shared client — do not create per-request clients

---

## 16. Testing Strategy

### Unit Tests (`__tests__/unit/`)

| Test File | What It Tests |
|-----------|--------------|
| `urlValidation.test.ts` | URL format regex; edge cases (no protocol, ftp://, empty) |
| `htmlStripping.test.ts` | Script/style removal; tag stripping; whitespace collapse; 10k truncation |
| `jsonParsing.test.ts` | Summary JSON parse; fallback on malformed JSON; key_insights array validation |

### Integration Tests (`__tests__/integration/`)

| Test File | What It Tests |
|-----------|--------------|
| `api.analyse.test.ts` | POST /api/analyse: 400 on missing URL, 400 on invalid format, mock Claude stream response, DB writes verified |
| `api.workflow.test.ts` | POST /api/workflow: idempotency (duplicate workflowRunId returns 200), all 6 steps execute in order, error state on Claude failure, DB column values correct |
| `api.submissions.test.ts` | GET /api/submissions: returns list, ?category filter returns subset, pagination params respected, no N+1 queries |
| `api.submissions-id.test.ts` | GET /api/submissions/[id]: 404 on unknown ID, 400 on invalid UUID, full detail response shape validated |

### E2E Tests (`__tests__/e2e/`)

| Test File | What It Tests |
|-----------|--------------|
| `submission-flow.test.ts` | Full user flow: load page → enter URL → submit → see streaming text → see deep analysis card → navigate to detail page → check all fields |

### Load Tests
- Target: `POST /api/analyse` — 10 concurrent requests; verify streaming latency < 3s to first token
- Tool: `autocannon` or `k6`

### Test Environment
- Mock Supabase client for unit/integration (jest.mock)
- Mock `@ai-sdk/anthropic` responses (jest.mock)
- Real Supabase + Anthropic for E2E (staging environment)

---

## 17. Known Risks

| Risk | Severity | Mitigation |
|------|----------|-----------|
| **Claude JSON parse failure** | Medium | Fallback defaults implemented for both prompts; raw text preserved for summary |
| **Streaming JSON confusion** — Claude is asked to return JSON but we display the stream progressively; the streamed text will be raw JSON characters | High | Parse JSON only in `onFinish`; display raw stream text to user (will show JSON structure); consider extracting just the summary field for streaming display vs storing |
| **Fire-and-forget workflow trigger may fail silently** | Medium | Errors logged via `console.error`; deep analysis card shows skeleton indefinitely; no automatic retry mechanism in v1 |
| **URL fetch timeout (10s) too short for slow sites** | Low | Backend arch uses 30s for workflow re-fetch; analyse route uses 10s; acceptable for MVP |
| **Vercel function cold start** | Low | `maxDuration` export set; warm-up not configured; first request may be slow |
| **Supabase anon key exposed client-side** | Low | RLS disabled; key is `anon` (public), not service role; no sensitive data risk for MVP |
| **`NEXT_PUBLIC_APP_URL` incorrect in production** | High | Must be set in Vercel env vars before deploy; workflow trigger will fail if wrong |
| **`deep_analysis.sentiment_confidence` is `numeric(3,2)`** | Medium | Must multiply by 100 for percentage display; Claude response must be clamped 0.00–1.00 before insert |
| **GIN index and Supabase JS client** | Medium | Use `supabase.rpc()` or raw SQL for reliable GIN index usage in category filter |
| **Two sequential `generateText` calls in workflow** | Medium | ~30-60s total for both; within 5-min `maxDuration`; but compound latency may cause Vercel timeout if Claude is slow |
| **No retry for failed workflow** | Medium | If workflow errors, no mechanism to re-trigger in v1; user would need to re-submit URL |
| **HTML stripping via regex** | Low | Regex-based stripping may miss edge cases; sufficient for MVP; `node-html-parser` upgrade path noted |
| **Polling for deep analysis (3s interval)** | Low | Creates unnecessary DB queries; acceptable for MVP; SSE or Supabase Realtime could replace in v2 |

---

## 18. Deployment Checklist

1. Set all env vars in Vercel project settings (team: `apextechs-projects`)
2. Verify `NEXT_PUBLIC_APP_URL` = `https://complex-test.vercel.app` (after first deploy, update if URL differs)
3. Verify `ANTHROPIC_API_KEY` is server-only (no `NEXT_PUBLIC_` prefix)
4. Confirm Vercel plan is Pro (required for `maxDuration = 300` on workflow route)
5. Run `npx vercel --token <token> --scope <team>` for initial deploy

---

PLANNER_CLAUDE_APPROVED
