# Schema Report — complex-test

**Project ID:** fgajpdyyjzbumkdcpqpm
**Region:** eu-west-2
**Database:** PostgreSQL 17.6.1.084
**Created:** 2026-03-27T11:27:55Z
**Status:** ACTIVE_HEALTHY

---

## Tables

### 1. `submissions`

RLS: **Disabled**

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| id | uuid | PRIMARY KEY | `gen_random_uuid()` |
| url | text | NOT NULL | — |
| title | text | nullable | — |
| content | text | nullable | — |
| status | text | NOT NULL, CHECK (`pending`, `fetching`, `analysing`, `complete`, `error`) | `'pending'` |
| error_message | text | nullable | — |
| created_at | timestamptz | NOT NULL | `now()` |

**Referenced by:**
- `ai_summaries.submission_id` (CASCADE)
- `deep_analysis.submission_id` (CASCADE)
- `workflow_runs.submission_id` (CASCADE)
- `ai_usage_log.submission_id` (CASCADE)

---

### 2. `ai_summaries`

RLS: **Disabled**

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| id | uuid | PRIMARY KEY | `gen_random_uuid()` |
| submission_id | uuid | NOT NULL, UNIQUE, FK → submissions(id) ON DELETE CASCADE | — |
| summary | text | nullable | — |
| key_insights | text[] | nullable | — |
| model_used | text | nullable | — |
| created_at | timestamptz | NOT NULL | `now()` |

**Foreign Keys:**
- `ai_summaries_submission_id_fkey`: submission_id → submissions(id) ON DELETE CASCADE

---

### 3. `deep_analysis`

RLS: **Disabled**

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| id | uuid | PRIMARY KEY | `gen_random_uuid()` |
| submission_id | uuid | NOT NULL, UNIQUE, FK → submissions(id) ON DELETE CASCADE | — |
| categories | text[] | nullable | — |
| sentiment | text | nullable, CHECK (`positive`, `negative`, `neutral`, `mixed`) | — |
| sentiment_confidence | numeric(3,2) | nullable | — |
| entities | jsonb | nullable | — |
| model_used | text | nullable | — |
| created_at | timestamptz | NOT NULL | `now()` |

**Foreign Keys:**
- `deep_analysis_submission_id_fkey`: submission_id → submissions(id) ON DELETE CASCADE

---

### 4. `workflow_runs`

RLS: **Disabled**

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| id | uuid | PRIMARY KEY | `gen_random_uuid()` |
| workflow_run_id | text | UNIQUE, NOT NULL | — |
| submission_id | uuid | NOT NULL, FK → submissions(id) ON DELETE CASCADE | — |
| status | text | NOT NULL, CHECK (`started`, `fetching`, `analysing`, `categorising`, `extracting`, `complete`, `error`) | `'started'` |
| step | text | nullable | — |
| error | text | nullable | — |
| started_at | timestamptz | NOT NULL | `now()` |
| completed_at | timestamptz | nullable | — |

**Foreign Keys:**
- `workflow_runs_submission_id_fkey`: submission_id → submissions(id) ON DELETE CASCADE

---

### 5. `ai_usage_log`

RLS: **Disabled**

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| id | uuid | PRIMARY KEY | `gen_random_uuid()` |
| submission_id | uuid | NOT NULL, FK → submissions(id) ON DELETE CASCADE | — |
| endpoint | text | nullable | — |
| model | text | nullable | — |
| prompt_tokens | integer | nullable | — |
| completion_tokens | integer | nullable | — |
| total_tokens | integer | nullable | — |
| latency_ms | integer | nullable | — |
| created_at | timestamptz | NOT NULL | `now()` |

**Foreign Keys:**
- `ai_usage_log_submission_id_fkey`: submission_id → submissions(id) ON DELETE CASCADE

---

## Indexes

| Index Name | Table | Column(s) | Type |
|------------|-------|-----------|------|
| idx_submissions_status | submissions | status | btree |
| idx_submissions_created_at | submissions | created_at DESC | btree |
| idx_ai_summaries_submission_id | ai_summaries | submission_id | btree |
| idx_deep_analysis_submission_id | deep_analysis | submission_id | btree |
| idx_deep_analysis_categories | deep_analysis | categories | GIN |
| idx_workflow_runs_submission_id | workflow_runs | submission_id | btree |
| idx_workflow_runs_workflow_run_id | workflow_runs | workflow_run_id | btree |
| idx_ai_usage_log_submission_id | ai_usage_log | submission_id | btree |

---

## Environment Variables

```
SUPABASE_URL=https://fgajpdyyjzbumkdcpqpm.supabase.co
SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZnYWpwZHl5anpidW1rZGNwcXBtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ2MTA4NzUsImV4cCI6MjA5MDE4Njg3NX0.lu-3iSmKlaqGP6eIvludZZBVIzxqPpsfkrsXX_eShQg
SUPABASE_PUBLISHABLE_KEY=sb_publishable_onZ0f9jMj4c9VhyY4Y-YEw_iZeMkWiL
SUPABASE_PROJECT_ID=fgajpdyyjzbumkdcpqpm
SUPABASE_DB_HOST=db.fgajpdyyjzbumkdcpqpm.supabase.co
```
