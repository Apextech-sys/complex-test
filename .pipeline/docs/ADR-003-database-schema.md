# ADR-003: 5-Table Normalized Database Schema

**Status:** Accepted
**Date:** 2026-03-27
**Project:** Apextech-sys/complex-test

---

## Context

The application has two distinct AI processing paths that produce different result types at different times:

1. **Streaming summary** (`/api/analyse`): runs immediately, produces `summary` text and `key_insights[]`, completes within ~15 seconds
2. **Background deep analysis** (`/api/workflow`): runs asynchronously after the summary, produces structured `categories[]`, `sentiment`, `sentiment_confidence`, and `entities` JSONB

These two processes are independent — the streaming summary can complete while deep analysis is still running, and either can fail without affecting the other. The schema must support querying, updating, and displaying each independently. Additionally, workflow observability (step-by-step progress) and AI cost tracking need their own persistence.

---

## Decision

Use a **5-table normalized schema** in Supabase PostgreSQL:

| Table | Purpose |
|-------|---------|
| `submissions` | Core record per URL submission; owns the `status` lifecycle |
| `ai_summaries` | 1:1 with submissions; stores streaming summary and key insights |
| `deep_analysis` | 1:1 with submissions; stores categories, sentiment, entities |
| `workflow_runs` | 1:1 with submissions; tracks step-by-step workflow progress |
| `ai_usage_log` | N:1 with submissions; one row per AI API call for cost/latency tracking |

`ai_summaries` and `deep_analysis` both have `UNIQUE` constraints on `submission_id`, enforcing the 1:1 relationship and enabling `ON CONFLICT ... DO UPDATE` upserts.

---

## Alternatives Considered

| Option | Reason Rejected |
|--------|----------------|
| **Single `analysis` table** | Cannot independently update streaming vs background results; partial updates cause null-column noise; status tracking becomes ambiguous |
| **Denormalized on `submissions`** | `submissions` table becomes wide and hard to extend; streaming summary and deep analysis columns mixed in same row; JOIN-free but poor separation of concerns |
| **JSONB blob on submissions** | Flexible but loses typed querying, indexing (e.g. GIN on categories), and the ability to update one analysis independently |
| **Separate microservice DBs** | Gross overkill for a single-project application |

---

## Consequences

**Positive:**
- Streaming summary and deep analysis can be written, read, and updated independently — no null columns when one completes before the other
- `deep_analysis.categories` is a native `text[]` with a GIN index, enabling efficient `= ANY()` filtering without JSON parsing
- `ai_usage_log` tracks both `/api/analyse` and `/api/workflow` calls with per-call granularity
- `workflow_runs` provides full step-level observability without polluting `submissions`
- `ON CONFLICT (submission_id) DO UPDATE` on `ai_summaries` and `deep_analysis` makes all writes idempotent

**Negative / Trade-offs:**
- `GET /api/submissions` requires a LEFT JOIN to `deep_analysis` for category filtering and display
- `GET /api/submissions/[id]` requires three LEFT JOINs (summaries, deep_analysis, workflow_runs)
- Slightly more complex queries vs a flat schema — mitigated by Supabase's query builder and the GIN index on categories
