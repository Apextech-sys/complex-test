# ADR-002: Manual Step-Tracking Workflow Pattern

**Status:** Accepted
**Date:** 2026-03-27
**Project:** Apextech-sys/complex-test

---

## Context

The deep analysis pipeline (categorisation, sentiment, entity extraction) must run asynchronously after the streaming summary completes. The initial architecture brief referenced a "Vercel Workflow" pattern. Investigation confirmed that `@vercel/workflow` does not exist as a published npm package — no such SDK is available.

The team needed a background job mechanism that provides:
- Idempotent execution (safe to retry)
- Step-level observability
- No additional infrastructure beyond what Vercel already provides
- Simple deployment (no queue servers, no workers, no external services)

---

## Decision

Implement the deep analysis workflow as a **standard Next.js App Router POST route** (`/api/workflow`) with **manual step tracking via the `workflow_runs` database table**.

Each workflow step updates `workflow_runs.status` and `workflow_runs.step` as it progresses (`started → fetching → analysing → extracting → categorising → complete`). Idempotency is enforced at two levels:
1. **Route entry**: Check `workflow_runs` for an existing `complete` run matching `workflow_run_id`; return 200 immediately if found.
2. **DB writes**: All upserts use `ON CONFLICT ... DO UPDATE`, making re-runs safe without pre-checks.

The workflow is triggered fire-and-forget from `/api/analyse` after the streaming `onFinish` callback — no `await`, no blocking.

---

## Alternatives Considered

| Option | Reason Rejected |
|--------|----------------|
| **`@vercel/workflow` SDK** | Does not exist as an npm package |
| **Bull / BullMQ** | Requires Redis; adds infrastructure cost and operational overhead for a pipeline test |
| **Inngest** | Third-party SaaS dependency; introduces a new account/billing/network hop; overkill for MVP |
| **Vercel Cron** | Pull-based; adds polling delay; not suitable for immediate post-analysis triggering |
| **Custom in-memory queue** | Not durable; lost on function cold start; no cross-invocation state |

---

## Consequences

**Positive:**
- Zero additional infrastructure — runs on existing Vercel serverless functions
- Full step visibility via `workflow_runs` table (queryable by Supabase dashboard or API)
- DB-level idempotency via `ON CONFLICT` upserts covers retries and duplicate triggers
- `maxDuration = 300` (5 minutes) on the route accommodates two sequential Claude calls plus DB operations
- Simple mental model: the workflow is just a sequential function with DB checkpoints

**Negative / Trade-offs:**
- No automatic retry on failure — a failed workflow stays in `error` state until manually re-triggered
- No built-in dead-letter queue or alerting on workflow failures
- The `workflow_run_id` is generated as `wf_${submissionId}_${Date.now()}`, meaning each new trigger from `/api/analyse` creates a new run — duplicate triggers produce separate (idempotent) run records rather than deduplicating to one
- All steps run sequentially within a single function invocation; no parallelism between AI calls
