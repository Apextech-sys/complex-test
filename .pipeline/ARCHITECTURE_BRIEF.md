# Architecture Brief: complex-test

## Product
AI-powered URL content analyser. Users paste a URL, the app fetches page content server-side, streams a Claude-powered summary and key insights back in real time. Background deep analysis (categorisation, sentiment, entity extraction) runs via Vercel Workflow with full idempotency. Past analyses shown in a filterable dashboard.

## Features
1. URL input — paste any URL to analyse
2. Server-side content fetching (no CORS issues)
3. Real-time streaming summary + key insights via Claude (Vercel AI SDK streamText)
4. Background deep analysis via Vercel Workflow:
   - Categorisation (tech, business, science, politics, etc.)
   - Sentiment analysis (positive/negative/neutral/mixed)
   - Entity extraction (people, companies, technologies mentioned)
5. All submissions + analyses persisted to Supabase
6. Dashboard with past analyses, filterable by category
7. Status tracking (pending → fetching → analysing → complete → error)

## Stack
- **Framework:** Next.js 14 App Router
- **Language:** TypeScript
- **Styling:** Tailwind CSS
- **Database:** Supabase PostgreSQL — new project in org vercel_icfg_CGBkFMI5HEFCHqPlLZ9RB9sQ, region eu-west-2
- **AI:** Vercel AI SDK (@ai-sdk/anthropic) with Claude claude-sonnet-4-5 via streamText
- **Background Jobs:** Vercel Workflow pattern (idempotent with workflowRunId)
- **Auth:** None (pipeline test)
- **Hosting:** Vercel (team: apextechs-projects)
- **Repo:** GitHub - Apextech-sys/complex-test

## Database Schema (5 tables)

### 1. submissions
- id: uuid PK DEFAULT gen_random_uuid()
- url: text NOT NULL
- title: text (extracted page title)
- content: text (fetched page content, truncated to 10k chars)
- status: text NOT NULL DEFAULT 'pending' CHECK (pending/fetching/analysing/complete/error)
- error_message: text
- created_at: timestamptz NOT NULL DEFAULT now()

### 2. ai_summaries
- id: uuid PK DEFAULT gen_random_uuid()
- submission_id: uuid NOT NULL FK → submissions(id) ON DELETE CASCADE, UNIQUE
- summary: text (streaming summary result)
- key_insights: text[] (array of insight strings)
- model_used: text
- created_at: timestamptz NOT NULL DEFAULT now()

### 3. deep_analysis
- id: uuid PK DEFAULT gen_random_uuid()
- submission_id: uuid NOT NULL FK → submissions(id) ON DELETE CASCADE, UNIQUE
- categories: text[] (e.g. ['technology', 'business'])
- sentiment: text CHECK (positive/negative/neutral/mixed)
- sentiment_confidence: numeric(3,2)
- entities: jsonb (structured: { people: [], companies: [], technologies: [] })
- model_used: text
- created_at: timestamptz NOT NULL DEFAULT now()

### 4. workflow_runs
- id: uuid PK DEFAULT gen_random_uuid()
- workflow_run_id: text UNIQUE NOT NULL
- submission_id: uuid NOT NULL FK → submissions(id) ON DELETE CASCADE
- status: text NOT NULL DEFAULT 'started' CHECK (started/fetching/analysing/categorising/extracting/complete/error)
- step: text
- error: text
- started_at: timestamptz NOT NULL DEFAULT now()
- completed_at: timestamptz

### 5. ai_usage_log
- id: uuid PK DEFAULT gen_random_uuid()
- submission_id: uuid NOT NULL FK → submissions(id) ON DELETE CASCADE
- endpoint: text (which API endpoint triggered this)
- model: text
- prompt_tokens: integer
- completion_tokens: integer
- total_tokens: integer
- latency_ms: integer
- created_at: timestamptz NOT NULL DEFAULT now()

## API Endpoints
- POST /api/analyse — accepts { url }, fetches content, streams summary via Claude
- POST /api/workflow — background deep analysis (categorise, sentiment, entities)
- GET /api/submissions — list past submissions with joined analysis, supports ?category= filter
- GET /api/submissions/[id] — single submission detail

## Pages
- / — URL input form + streaming results + past submissions dashboard
- /submission/[id] — detailed view of a single analysis

## Non-Goals
- Authentication, rate limiting, PDF/file parsing, multi-language, real-time collaboration
