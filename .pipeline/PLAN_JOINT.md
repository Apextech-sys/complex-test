# PLAN_JOINT.md — URL Content Analyser: Joint Implementation Plan
**Authors:** planner-claude + planner-openai (debate merge)
**Date:** 2026-03-27
**Project:** Apextech-sys/complex-test — AI-Powered URL Content Analyser
**Status:** APPROVED FOR TECH LEAD

---

## 1. Complete File Tree

```
complex-test/
├── .env.local                                        # Never committed
├── .env.example                                      # Placeholder template
├── .gitignore
├── next.config.ts                                    # Next.js config (maxDuration exports)
├── tailwind.config.ts
├── postcss.config.js
├── tsconfig.json
├── package.json
│
├── src/
│   ├── app/
│   │   ├── layout.tsx                                # Root layout
│   │   ├── globals.css                               # Tailwind directives
│   │   ├── page.tsx                                  # Home: form + result + dashboard
│   │   ├── submission/
│   │   │   └── [id]/
│   │   │       └── page.tsx                          # Submission detail page
│   │   └── api/
│   │       ├── analyse/
│   │       │   └── route.ts                          # POST /api/analyse (streamText)
│   │       ├── workflow/
│   │       │   └── route.ts                          # POST /api/workflow (6-step)
│   │       └── submissions/
│   │           ├── route.ts                          # GET /api/submissions
│   │           └── [id]/
│   │               └── route.ts                      # GET /api/submissions/[id]
│   │
│   ├── components/
│   │   ├── UrlForm.tsx
│   │   ├── StreamingResult.tsx
│   │   ├── DeepAnalysisCard.tsx                      # categories + sentiment + entities
│   │   ├── Dashboard/
│   │   │   ├── DashboardCard.tsx                     # Single submission card in grid
│   │   │   └── FilterBar.tsx                         # Category chip filter
│   │   └── ui/
│   │       ├── StatusBadge.tsx                       # Reusable status pill
│   │       ├── CategoryChip.tsx                      # Reusable category chip
│   │       └── SentimentBadge.tsx                    # Reusable sentiment badge
│   │
│   ├── context/
│   │   └── SubmissionContext.tsx                     # Active submission shared state
│   │
│   ├── hooks/
│   │   ├── useAnalyse.ts                             # Streaming fetch + state
│   │   ├── useDeepAnalysisPoll.ts                    # Polls for deep_analysis completion
│   │   └── useSubmissions.ts                         # Dashboard data + category filter
│   │
│   ├── lib/
│   │   ├── supabase.ts                               # Supabase singleton
│   │   └── utils.ts                                  # stripHtml, isValidUrl, truncate
│   │
│   ├── constants/
│   │   └── prompts.ts                                # All AI system prompts
│   │
│   └── types/
│       └── index.ts                                  # All TypeScript interfaces
│
├── tests/
│   ├── unit/
│   │   ├── utils.test.ts                             # stripHtml, isValidUrl edge cases
│   │   └── jsonParsing.test.ts                       # AI response parse + fallbacks
│   ├── integration/
│   │   ├── analyse-route.test.ts
│   │   ├── workflow-route.test.ts
│   │   ├── submissions-route.test.ts
│   │   └── submissions-id-route.test.ts
│   └── e2e/
│       └── analyse.cy.ts                             # Cypress full flow
│
└── .github/
    └── workflows/
        └── ci.yml                                    # Run tests on push/PR
```

---

## 2. NPM Dependencies

### Runtime

```json
{
  "next": "14.2.3",
  "react": "18.3.0",
  "react-dom": "18.3.0",
  "typescript": "5.4.2",
  "tailwindcss": "3.4.4",
  "postcss": "latest",
  "autoprefixer": "latest",
  "clsx": "2.1.0",
  "ai": "^3.0.2",
  "@ai-sdk/anthropic": "^0.14.0",
  "@supabase/supabase-js": "2.39.5",
  "zod": "3.22.4",
  "uuid": "9.0.1"
}
```

### Dev

```json
{
  "@types/node": "latest",
  "@types/react": "latest",
  "@types/react-dom": "latest",
  "@types/uuid": "latest",
  "vitest": "1.4.0",
  "supertest": "6.4.2",
  "@testing-library/react": "14.0.0",
  "@testing-library/jest-dom": "latest",
  "cypress": "13.7.3"
}
```

### Install Commands

```bash
npm install next@14.2.3 react@18.3.0 react-dom@18.3.0 typescript@5.4.2 \
  tailwindcss@3.4.4 postcss autoprefixer clsx@2.1.0 \
  ai@^3.0.2 @ai-sdk/anthropic@^0.14.0 \
  @supabase/supabase-js@2.39.5 zod@3.22.4 uuid@9.0.1

npm install --save-dev @types/node @types/react @types/react-dom @types/uuid \
  vitest@1.4.0 supertest@6.4.2 \
  @testing-library/react@14.0.0 @testing-library/jest-dom \
  cypress@13.7.3

npx tailwindcss init -p
```

**Do NOT install:** `@anthropic-ai/sdk` directly — Vercel AI SDK handles transport.

---

## 3. Environment Variables

**File:** `.env.local`

```env
# Supabase (public — safe for client bundle)
NEXT_PUBLIC_SUPABASE_URL=https://fgajpdyyjzbumkdcpqpm.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZnYWpwZHl5anpidW1rZGNwcXBtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ2MTA4NzUsImV4cCI6MjA5MDE4Njg3NX0.lu-3iSmKlaqGP6eIvludZZBVIzxqPpsfkrsXX_eShQg

# Anthropic — server-only, NEVER prefix with NEXT_PUBLIC_
ANTHROPIC_API_KEY=<from CREDENTIALS.md>

# App base URL — used for internal workflow trigger
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

**Vercel production values:**
- `NEXT_PUBLIC_APP_URL` → `https://complex-test.vercel.app`
- `ANTHROPIC_API_KEY` → server-only (no `NEXT_PUBLIC_` prefix ever)

---

## 4. TypeScript Types

**File:** `src/types/index.ts`

```typescript
export type SubmissionStatus = 'pending' | 'fetching' | 'analysing' | 'complete' | 'error';
export type WorkflowStatus = 'started' | 'fetching' | 'analysing' | 'categorising' | 'extracting' | 'complete' | 'error';
export type Sentiment = 'positive' | 'negative' | 'neutral' | 'mixed';

// DB row shapes (column names match SCHEMA_REPORT.md exactly)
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

// API response shapes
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

export interface SubmissionsResponse {
  submissions: SubmissionListItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface SubmissionDetailResponse {
  submission: Submission;
  summary: AiSummary | null;
  deep_analysis: DeepAnalysis | null;
  workflow_run: WorkflowRun | null;
}

// Zod-validated request types (mirrors used in API routes)
export interface AnalyseRequest {
  url: string;
}

export interface WorkflowRequest {
  submissionId: string;
  workflowRunId: string;
}
```

---

## 5. Implementation Order (dependency-driven)

### Phase 1: Foundation
1. `package.json` → install dependencies
2. `tsconfig.json`, `tailwind.config.ts`, `postcss.config.js`, `next.config.ts`
3. `.env.local` (from template above)
4. `src/types/index.ts` — all interfaces
5. `src/lib/supabase.ts` — singleton client
6. `src/lib/utils.ts` — `isValidUrl`, `stripHtml`, `truncate`
7. `src/constants/prompts.ts` — all AI system prompts
8. `src/app/globals.css` + `src/app/layout.tsx`

### Phase 2: API Routes (no UI dependency)
9. `src/app/api/submissions/route.ts` — GET /api/submissions
10. `src/app/api/submissions/[id]/route.ts` — GET /api/submissions/[id]
11. `src/app/api/workflow/route.ts` — POST /api/workflow (6-step deep analysis)
12. `src/app/api/analyse/route.ts` — POST /api/analyse (streamText; fires workflow)

### Phase 3: Context + Hooks (depends on API + types)
13. `src/context/SubmissionContext.tsx` — shared active submission state
14. `src/hooks/useAnalyse.ts` — streaming fetch, status tracking
15. `src/hooks/useDeepAnalysisPoll.ts` — polls /api/submissions/[id] for deep_analysis
16. `src/hooks/useSubmissions.ts` — dashboard list + category filter + pagination

### Phase 4: UI Atoms (no external dependencies)
17. `src/components/ui/StatusBadge.tsx`
18. `src/components/ui/CategoryChip.tsx`
19. `src/components/ui/SentimentBadge.tsx`

### Phase 5: Feature Components (depends on atoms + types)
20. `src/components/Dashboard/FilterBar.tsx`
21. `src/components/Dashboard/DashboardCard.tsx`
22. `src/components/DeepAnalysisCard.tsx` — skeleton / error / full card
23. `src/components/StreamingResult.tsx` — stream display + DeepAnalysisCard
24. `src/components/UrlForm.tsx` — URL input, validation, submit

### Phase 6: Pages
25. `src/app/page.tsx` — home (UrlForm + StreamingResult + dashboard)
26. `src/app/submission/[id]/page.tsx` — detail page

### Phase 7: Tests + CI
27. Unit tests (`tests/unit/`)
28. Integration tests (`tests/integration/`)
29. Cypress E2E (`tests/e2e/`)
30. `.github/workflows/ci.yml`

---

## 6. API Routes: Detailed Specification

### POST /api/analyse
**File:** `src/app/api/analyse/route.ts`
**Export:** `export const maxDuration = 60;`

**Zod schema:**
```typescript
const AnalyseSchema = z.object({ url: z.string().url() });
```

**Flow:**
1. Parse + validate body with Zod → 400 on error
2. `INSERT INTO submissions (url, status) VALUES ($url, 'pending') RETURNING id`
3. `UPDATE submissions SET status = 'fetching'`
4. `fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; URLAnalyser/1.0)', 'Accept': 'text/html' }, redirect: 'follow' })`
5. Check `response.ok`; call `stripHtml()` from `lib/utils.ts`; extract `<title>` tag; truncate to 10,000 chars
6. `UPDATE submissions SET title=$title, content=$content, status='analysing'`
7. `streamText({ model: anthropic('claude-sonnet-4-5'), system: SUMMARY_SYSTEM_PROMPT, messages: [{ role: 'user', content: pageContent }], onFinish: ... })`
8. In `onFinish`:
   - Parse JSON → extract `summary` + `key_insights`
   - `INSERT INTO ai_summaries (submission_id, summary, key_insights, model_used)`
   - `INSERT INTO ai_usage_log (submission_id, endpoint, model, prompt_tokens, completion_tokens, total_tokens, latency_ms)`
   - `UPDATE submissions SET status='complete'`
   - Fire-and-forget: `fetch('/api/workflow', { method: 'POST', body: JSON.stringify({ submissionId, workflowRunId: uuidv4() }) })`
9. `return result.toDataStreamResponse()`

**Error responses:**
- Invalid URL (Zod) → 400 `{ error: 'Invalid URL format' }`
- Missing url → 400 `{ error: 'url is required' }`
- Non-2xx fetch → UPDATE status='error'; 422 `{ error: 'Failed to fetch URL: HTTP <code>' }`
- Network failure → UPDATE status='error'; 503 `{ error: 'URL unreachable: <reason>' }`
- Claude error → UPDATE status='error'; 500 `{ error: 'AI analysis failed' }`

---

### POST /api/workflow
**File:** `src/app/api/workflow/route.ts`
**Export:** `export const maxDuration = 300;`

**Zod schema:**
```typescript
const WorkflowSchema = z.object({
  submissionId: z.string().uuid(),
  workflowRunId: z.string().min(1),
});
```

**6-Step Flow:**

| Step | Label | `workflow_runs.status` | `workflow_runs.step` | DB Action |
|------|-------|----------------------|---------------------|-----------|
| 1 | record-start | `'started'` | `'record-start'` | UPSERT `workflow_runs` ON CONFLICT (workflow_run_id) DO UPDATE; bail if status='complete' |
| 2 | fetch-content | `'fetching'` | `'fetch-content'` | SELECT `submissions`(id, url, content); fetch URL if content IS NULL; UPDATE `submissions` SET title, content |
| 3 | analyse-sentiment | `'analysing'` | `'analyse-sentiment'` | `generateText` → parse JSON → extract sentiment, sentiment_confidence, categories; fallback on parse error |
| 4 | extract-entities | `'extracting'` | `'extract-entities'` | `generateText` → parse JSON → extract people/companies/technologies; fallback to empty arrays |
| 5 | store-results | `'categorising'` | `'store-results'` | UPSERT `deep_analysis` ON CONFLICT (submission_id); INSERT ×2 `ai_usage_log` |
| 6 | complete | `'complete'` | `'complete'` | UPDATE `submissions` SET status='complete'; UPDATE `workflow_runs` SET status='complete', completed_at=now() |

**Idempotency:** Check `workflow_runs` WHERE `workflow_run_id = ?`; if status='complete' return 200 immediately.

**Error handling:** Wrap all steps in try/catch → UPDATE `workflow_runs` SET status='error', error=message, completed_at=now(); UPDATE `submissions` SET status='error', error_message=message; return 500.

---

### GET /api/submissions
**File:** `src/app/api/submissions/route.ts`

**Query params:** `category?` (string), `limit` (int, default 20, max 100), `offset` (int, default 0)

**SQL:**
```sql
SELECT
  s.id, s.url, s.title, s.status, s.created_at,
  da.categories, da.sentiment, da.sentiment_confidence
FROM submissions s
LEFT JOIN deep_analysis da ON da.submission_id = s.id
WHERE (
  $1::text IS NULL
  OR $1 = ANY(da.categories)       -- uses GIN index idx_deep_analysis_categories
)
ORDER BY s.created_at DESC
LIMIT $2 OFFSET $3;
```

Separate COUNT query for `total`. No N+1 queries.

**Response shape:** `SubmissionsResponse` (see types)

---

### GET /api/submissions/[id]
**File:** `src/app/api/submissions/[id]/route.ts`

**UUID validation:** `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i` → 400 if invalid

**SQL:**
```sql
SELECT
  s.*,
  ais.id AS summary_id, ais.summary, ais.key_insights,
  ais.model_used AS summary_model_used, ais.created_at AS summary_created_at,
  da.id AS da_id, da.categories, da.sentiment, da.sentiment_confidence,
  da.entities, da.model_used AS da_model_used, da.created_at AS da_created_at,
  wr.id AS wr_id, wr.workflow_run_id, wr.status AS wr_status,
  wr.step AS wr_step, wr.error AS wr_error, wr.started_at, wr.completed_at
FROM submissions s
LEFT JOIN ai_summaries ais ON ais.submission_id = s.id
LEFT JOIN deep_analysis da ON da.submission_id = s.id
LEFT JOIN workflow_runs wr ON wr.submission_id = s.id
WHERE s.id = $1::uuid
LIMIT 1
```

**404:** `{ error: 'Submission not found' }` when no row found.

---

## 7. Utility Functions

**File:** `src/lib/utils.ts`

```typescript
/**
 * Validate URL format (must be http or https)
 */
export function isValidUrl(input: string): boolean {
  try {
    const url = new URL(input);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Strip HTML tags, scripts, styles; collapse whitespace
 */
export function stripHtml(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract <title> tag content from HTML; fallback to url string
 */
export function extractTitle(html: string, fallback: string): string {
  const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return match?.[1]?.trim() ?? fallback;
}

/**
 * Truncate string to maxLength characters
 */
export function truncate(text: string, maxLength = 10_000): string {
  return text.slice(0, maxLength);
}
```

---

## 8. AI Prompts

**File:** `src/constants/prompts.ts`

```typescript
export const SUMMARY_SYSTEM_PROMPT = `
You are an expert content analyst. Analyse the following web page content and provide:
1. A concise summary (2-4 paragraphs)
2. Key insights (5-8 bullet points of the most important takeaways)

Respond with ONLY a JSON object in this exact format:
{
  "summary": "...",
  "key_insights": ["insight 1", "insight 2", ...]
}

Do not include any text before or after the JSON object.
`;

export const SENTIMENT_ANALYSIS_PROMPT = `
Analyse the following web page content and return a JSON object with:
- "sentiment": one of "positive", "negative", "neutral", "mixed"
- "sentiment_confidence": a decimal between 0.00 and 1.00
- "categories": an array of 1-3 strings from: technology, business, science, politics, health, entertainment, sports, education, finance, other

Return only valid JSON. No markdown, no explanation.
`;

export const ENTITY_EXTRACTION_PROMPT = `
Extract named entities from the following web page content and return a JSON object with:
- "people": array of full names of people mentioned (max 10)
- "companies": array of company or organisation names mentioned (max 10)
- "technologies": array of technology names, frameworks, products, or tools mentioned (max 10)

If no entities of a type are found, return an empty array for that key.
Return only valid JSON. No markdown, no explanation.
`;
```

---

## 9. Supabase Client

**File:** `src/lib/supabase.ts`

```typescript
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Single shared client — do not create per-request instances
export const supabase = createClient(supabaseUrl, supabaseAnonKey);
```

- Project ID: `fgajpdyyjzbumkdcpqpm`
- Region: `eu-west-2`
- RLS: disabled on all tables

---

## 10. React Context

**File:** `src/context/SubmissionContext.tsx`

```typescript
'use client';

import { createContext, useContext, useState } from 'react';
import { SubmissionStatus } from '@/types';

interface SubmissionContextValue {
  submissionId: string | null;
  setSubmissionId: (id: string | null) => void;
  status: SubmissionStatus | null;
  setStatus: (s: SubmissionStatus | null) => void;
}

const SubmissionContext = createContext<SubmissionContextValue | null>(null);

export function SubmissionProvider({ children }: { children: React.ReactNode }) {
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [status, setStatus] = useState<SubmissionStatus | null>(null);
  return (
    <SubmissionContext.Provider value={{ submissionId, setSubmissionId, status, setStatus }}>
      {children}
    </SubmissionContext.Provider>
  );
}

export function useSubmissionContext() {
  const ctx = useContext(SubmissionContext);
  if (!ctx) throw new Error('useSubmissionContext must be used within SubmissionProvider');
  return ctx;
}
```

Wrap `src/app/page.tsx` in `<SubmissionProvider>` — no Redux needed.

---

## 11. Hooks

### useAnalyse (`src/hooks/useAnalyse.ts`)

State managed: `submissionId`, `status`, `summaryText`, `keyInsights`, `isStreaming`, `error`

```typescript
// Stream parsing — Vercel AI SDK data stream format
const reader = response.body!.getReader();
const decoder = new TextDecoder();
let buffer = '';

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  const lines = buffer.split('\n');
  buffer = lines.pop() ?? '';
  for (const line of lines) {
    if (line.startsWith('0:')) {
      const token = JSON.parse(line.slice(2));
      setSummaryText(prev => prev + token);
    }
  }
}
// After stream: parse last JSON blob for key_insights
```

**Note:** Parse JSON only in `onFinish` / after stream ends. Do not try to parse the progressive stream as JSON — display raw accumulated text to user while streaming.

### useDeepAnalysisPoll (`src/hooks/useDeepAnalysisPoll.ts`)

Polls `GET /api/submissions/[id]` every 3s after `status === 'complete'` until `deep_analysis` is populated. Clears interval on unmount or when data arrives.

```typescript
useEffect(() => {
  if (!submissionId || deepAnalysis) return;
  const interval = setInterval(async () => {
    const res = await fetch(`/api/submissions/${submissionId}`);
    const data: SubmissionDetailResponse = await res.json();
    if (data.deep_analysis) {
      setDeepAnalysis(data.deep_analysis);
      clearInterval(interval);
    }
  }, 3000);
  return () => clearInterval(interval);
}, [submissionId, deepAnalysis]);
```

### useSubmissions (`src/hooks/useSubmissions.ts`)

Fetches `GET /api/submissions?category=&limit=&offset=`. Manages `submissions[]`, `total`, `isLoading`, `activeCategory`, `offset`. `loadMore()` increments offset and appends. Re-fetches when `activeCategory` changes.

---

## 12. Component Specifications

### UrlForm (`src/components/UrlForm.tsx`)
- Props: none (reads/writes via `SubmissionContext` + calls `useAnalyse`)
- State: `inputValue`, `validationError`
- Validation via `isValidUrl()` from `lib/utils.ts`
- Submit on Enter or button click; button disabled when empty, invalid, or loading
- Button states: "Analyse" (idle) / spinner + "Analysing…" (loading)

### StreamingResult (`src/components/StreamingResult.tsx`)
- Props: `submissionId`, `status`, `summaryText`, `keyInsights`, `isStreaming`, `error`
- Sections in order:
  1. `StatusBadge` (current status)
  2. Streaming summary text with blinking CSS cursor while `isStreaming`
  3. Key insights list (fades in after streaming completes)
  4. `DeepAnalysisCard` (skeleton → full card via `useDeepAnalysisPoll`)

### DeepAnalysisCard (`src/components/DeepAnalysisCard.tsx`)
- Props: `data: DeepAnalysis | null`, `loading: boolean`, `error: string | null`
- Skeleton: shimmer blocks when `loading && !data`
- Error: red-tinted card with error message when `error` is set
- Full card:
  - Categories: `CategoryChip` per `deep_analysis.categories[]`
  - Sentiment: `SentimentBadge` + `(deep_analysis.sentiment_confidence * 100).toFixed(0)%`
  - Entities: three columns (People / Companies / Technologies) from `deep_analysis.entities` JSONB; "None identified" if empty

### UI Atoms
- **StatusBadge** — colour-coded pill: pending=grey, fetching=blue, analysing=purple, complete=green, error=red
- **CategoryChip** — colour by domain: technology=blue, business=green, science=teal, politics=orange, health=pink
- **SentimentBadge** — positive=green, negative=red, neutral=grey, mixed=yellow; use `clsx` for conditional classes

### Dashboard/DashboardCard (`src/components/Dashboard/DashboardCard.tsx`)
- Props: `SubmissionListItem`
- Shows: title (2-line ellipsis), URL (truncated 60 chars), `StatusBadge`, up to 3 `CategoryChip`s ("+N more" if overflow), formatted date
- Full card is a Next.js `<Link>` to `/submission/[id]`

### Dashboard/FilterBar (`src/components/Dashboard/FilterBar.tsx`)
- Props: `categories: string[]`, `activeCategory: string | null`, `onSelect(c: string | null): void`
- "All" chip first; active chip filled; selecting updates `?category=` query param via `router.replace()`
- Hidden if no categories exist

---

## 13. Streaming: Server → Client

**Server (`/api/analyse/route.ts`):**
```typescript
export const maxDuration = 60;
const result = streamText({ model: anthropic('claude-sonnet-4-5'), ... });
return result.toDataStreamResponse();
// Content-Type: text/event-stream
// Each text token: 0:"<token>"\n
```

**Client (`useAnalyse.ts`):**
```typescript
const response = await fetch('/api/analyse', { method: 'POST', body: ... });
// ReadableStream parse — see hook spec above
// Buffer incomplete lines across chunks to avoid JSON.parse errors
```

**Critical:** `toDataStreamResponse()` sends SSE format. Parse lines starting with `0:` only. `JSON.parse(line.slice(2))` yields the token string.

---

## 14. Exact Column Names (from SCHEMA_REPORT.md)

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

## 15. Testing Strategy

### Unit Tests (Vitest) — `tests/unit/`

| File | What It Tests |
|------|--------------|
| `utils.test.ts` | `stripHtml` edge cases (scripts, styles, nested tags); `isValidUrl` (http, https, ftp, empty); `extractTitle` fallback; `truncate` boundary |
| `jsonParsing.test.ts` | Summary JSON parse; fallback on malformed JSON; `key_insights` array validation; sentiment/entity fallbacks |

### Integration Tests (Vitest + Supertest) — `tests/integration/`

| File | What It Tests |
|------|--------------|
| `analyse-route.test.ts` | 400 on missing/invalid URL; mocked Claude stream; DB writes verified (mocked Supabase) |
| `workflow-route.test.ts` | Idempotency (duplicate `workflowRunId` → 200); all 6 steps fire in order; error → status='error' in DB |
| `submissions-route.test.ts` | Returns list; `?category=` filter; pagination; no N+1 queries |
| `submissions-id-route.test.ts` | 404 on unknown ID; 400 on invalid UUID; full response shape validated |

### E2E Tests (Cypress) — `tests/e2e/`

| File | What It Tests |
|------|--------------|
| `analyse.cy.ts` | Load page → enter URL → submit → see streaming text → DeepAnalysisCard populates → navigate to detail page → all fields visible; category filter narrows dashboard |

### Load Tests (optional, k6)
- Target: `POST /api/analyse` — 20 rpm; first token latency < 3s; no 500s

### Mock Strategy
- Unit/integration: `vi.mock('@supabase/supabase-js')`, `vi.mock('ai')`, `vi.mock('@ai-sdk/anthropic')`
- E2E: real Supabase + Anthropic on staging env

---

## 16. CI/CD

**File:** `.github/workflows/ci.yml`

```yaml
name: CI
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
      - run: npm ci
      - run: npm run test        # Vitest unit + integration
      - run: npm run build       # Ensure build passes
```

Cypress E2E runs separately against preview deploy (Vercel preview URL).

---

## 17. Known Risks

| Risk | Severity | Mitigation |
|------|----------|-----------|
| **Claude JSON parse failure** | Medium | try/catch with fallback defaults for all AI responses |
| **Streaming JSON confusion** — streamed text is raw JSON characters | High | Parse JSON only in `onFinish`; display accumulated stream text as-is to user; do not attempt progressive JSON parse |
| **Fire-and-forget workflow may fail silently** | Medium | Log via `console.error`; DeepAnalysisCard stays skeleton; no auto-retry in v1 |
| **`NEXT_PUBLIC_APP_URL` wrong in production** | High | Must be set in Vercel env vars before deploy; workflow trigger will fail if not set |
| **`sentiment_confidence` is `numeric(3,2)`** | Medium | Must multiply by 100 for % display; clamp Claude output 0.00–1.00 before insert |
| **GIN index with Supabase JS client** | Medium | Use `supabase.rpc()` or raw SQL for reliable GIN index usage in category filter |
| **Two sequential `generateText` calls in workflow** | Medium | ~30-60s total; within 5-min `maxDuration`; compound latency risk on slow Claude days |
| **URL fetch timeout (10s)** | Low | Acceptable for MVP; workflow step 2 uses 30s as fallback |
| **HTML regex stripping edge cases** | Low | Sufficient for MVP; upgrade to `node-html-parser` in v2 |
| **3s polling creates DB load** | Low | Acceptable for MVP; replace with Supabase Realtime in v2 |
| **Unauthenticated POST abuse** | Medium | Out of scope v1; add rate limiting in v2 |
| **Spam/harmful URLs** | Medium | No sanitisation in v1; add domain allowlist in v2 |

---

## 18. Deployment Checklist

1. Set all env vars in Vercel project settings (team: `apextechs-projects`)
2. `NEXT_PUBLIC_APP_URL` = `https://complex-test.vercel.app` (update after first deploy if URL differs)
3. `ANTHROPIC_API_KEY` — confirm NO `NEXT_PUBLIC_` prefix
4. Confirm Vercel plan is **Pro** (required for `maxDuration = 300` on workflow route)
5. Run: `npx vercel --token vcp_... --scope team_uNx0V7vu6RWAhjwTmDNj3naZ`
6. Confirm preview URL works, then promote to production

---

## Debate Resolution

### What was taken from PLAN_CLAUDE (planner-claude):

| Decision | Rationale |
|----------|-----------|
| `next.config.ts` (TypeScript config file) | Cleaner for a TypeScript project than `.mjs` |
| `src/types/index.ts` naming | `index.ts` allows cleaner `from '@/types'` imports vs `api.ts` |
| Explicit `maxDuration` exports on both API routes | Required for Vercel timeout control; OpenAI plan omitted |
| Detailed 6-step workflow table with exact DB columns | Implementation-ready precision; OpenAI plan was higher-level |
| Full risk table with severity ratings | More actionable for Tech Lead; OpenAI's list was less detailed |
| Three distinct AI prompts (SUMMARY, SENTIMENT, ENTITY) | OpenAI plan referenced `prompts.ts` without specifying content |
| Detailed streaming parse code with buffer handling | Critical edge case for incomplete chunk handling |
| Fire-and-forget workflow trigger via `uuidv4()` | Explicit workflowRunId generation for idempotency |
| `NEXT_PUBLIC_APP_URL` risk explicitly called out | High severity risk OpenAI plan did not flag |
| Deployment checklist | Concrete steps for first deploy |

### What was taken from PLAN_OPENAI (planner-openai):

| Decision | Rationale |
|----------|-----------|
| `DeepAnalysisCard` naming (vs `AnalysisCard`) | More descriptive and self-documenting |
| `Dashboard/` subfolder with `DashboardCard.tsx` + `FilterBar.tsx` | Better organisation; cleaner separation of concerns |
| `ui/` subfolder with `StatusBadge`, `CategoryChip`, `SentimentBadge` atoms | Reusable primitives reduce code duplication; better composability |
| `lib/utils.ts` for shared utility functions | `stripHtml`, `isValidUrl`, `extractTitle` are testable and DRY |
| React context (`SubmissionContext`) for shared state | Cleaner than prop-drilling between `UrlForm` and `StreamingResult` |
| **Vitest** as test framework (not Jest) | Faster, ESM-native, better for Next.js 14; no transform config needed |
| **Cypress** for E2E (not Jest) | Gold standard for browser E2E; real browser automation |
| Zod validation on API request bodies | Better type safety, cleaner validation error messages |
| `uuid` package for `workflowRunId` generation | Explicit, reliable; better than ad-hoc generation |
| `clsx` for conditional Tailwind classes | Standard practice for conditional class composition |
| `useDeepAnalysisPoll.ts` as separate hook | Cleaner separation; polling logic isolated from streaming logic |
| GitHub Actions CI setup | Essential for pipeline quality; Claude plan omitted |
| DB connection smoke test in integration suite | Good practice to verify credentials before component tests |

### Disagreement Resolutions

| Disagreement | Winner | Reason |
|-------------|--------|--------|
| Config format: `.ts` vs `.mjs` | Claude (`.ts`) | TypeScript projects should use TS configs |
| Component naming: `AnalysisCard` vs `DeepAnalysisCard` | OpenAI | More descriptive |
| Flat vs organised component structure | OpenAI | Better long-term maintainability |
| Jest vs Vitest | OpenAI | Vitest is faster and ESM-native for Next.js |
| Jest E2E vs Cypress | OpenAI | Cypress is purpose-built for browser E2E |
| Inline validation vs Zod | OpenAI | Type safety + better error messages |
| Inline utilities vs `lib/utils.ts` | OpenAI | Testable, DRY, reusable |
| `types/index.ts` vs `types/api.ts` | Claude | Cleaner import paths |
| Single `useAnalyse` hook vs split hooks | OpenAI | Separation of concerns |
| No context vs `SubmissionContext` | OpenAI | Avoids prop-drilling |

---

PLANNER_CLAUDE_APPROVED
