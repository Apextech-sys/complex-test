# ADR-005: Claude claude-sonnet-4-5 for All AI Analysis

**Status:** Accepted
**Date:** 2026-03-27
**Project:** Apextech-sys/complex-test

---

## Context

The application requires AI inference at two points:

1. **Streaming summary** (`/api/analyse`): Must begin streaming tokens quickly (< 3 seconds after content fetch), produce a coherent 2–4 paragraph summary plus 5–8 key insights, and return valid JSON.
2. **Background deep analysis** (`/api/workflow`): Two sequential `generateText` calls — one for sentiment + categories, one for entity extraction. Quality matters; speed is less critical since results are polled asynchronously.

Both paths use the Vercel AI SDK with the `@ai-sdk/anthropic` provider. The model choice affects: output quality, time-to-first-token (TTFT), per-call cost, and JSON reliability.

---

## Decision

Use **`claude-sonnet-4-5`** (accessed via `anthropic('claude-sonnet-4-5')`) for **both** the streaming summary and the background deep analysis.

A single model is used across all AI calls for consistency and operational simplicity. The `ANTHROPIC_API_KEY` environment variable is the only credential required.

---

## Alternatives Considered

| Option | Reason Rejected |
|--------|----------------|
| **GPT-4o (OpenAI)** | Requires a separate API key and `@ai-sdk/openai` provider; introduces a second vendor dependency; comparable quality but splits the AI supply chain |
| **Claude Opus 4** | Higher quality but significantly slower TTFT and higher cost per token; overkill for structured JSON extraction tasks; would increase streaming latency beyond the 3-second target |
| **Claude Haiku** | Lower cost and faster TTFT but less reliable JSON output for complex entity extraction; higher risk of malformed responses requiring fallback logic |
| **Local models (Ollama, LM Studio)** | Not available on Vercel serverless; would require a separate inference server; unacceptable operational complexity for a pipeline test |
| **Different models per path** | Adds operational complexity (two API keys or two provider configs); inconsistent JSON formatting between summary and deep analysis paths; harder to debug |

---

## Consequences

**Positive:**
- Single API key (`ANTHROPIC_API_KEY`) covers all AI calls
- Consistent JSON output reliability across both streaming and background paths
- Good balance of quality, speed, and cost for both use cases
- Vercel AI SDK's `@ai-sdk/anthropic` handles rate limiting, retries (via wrapper), and token usage reporting uniformly
- `claude-sonnet-4-5` reliably follows JSON-only instructions, reducing parse failures in both routes

**Negative / Trade-offs:**
- More expensive per token than Haiku; at scale, a tiered model strategy (Haiku for entity extraction, Sonnet for summaries) would reduce costs
- If Anthropic deprecates `claude-sonnet-4-5`, both paths require a model version update simultaneously
- No fallback model if Anthropic experiences an outage — the entire AI layer is single-vendor
- Retry logic (3× with exponential backoff on 429s) is implemented manually in the route rather than by the SDK
