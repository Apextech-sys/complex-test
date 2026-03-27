# ADR-001: Streaming Architecture for Real-Time AI Analysis

**Status:** Accepted
**Date:** 2026-03-27
**Project:** Apextech-sys/complex-test

---

## Context

The URL Content Analyser needs to display AI-generated summaries to users as they are being produced. A Claude analysis of a 10,000-character page can take 5–15 seconds to complete. Without streaming, users would stare at a blank loading screen until the full response arrived — a poor experience that drives abandonment.

The team evaluated several options for delivering progressive AI output to the browser. The solution needed to work within the Next.js 14 App Router + Vercel deployment model without adding complex infrastructure.

---

## Decision

Use **Vercel AI SDK `streamText`** (package: `ai`) with the Anthropic provider (`@ai-sdk/anthropic`) for the `POST /api/analyse` endpoint.

The route calls `streamText({ model: anthropic('claude-sonnet-4-5'), ... })` and returns `result.toDataStreamResponse()`, which streams tokens to the client over a standard HTTP response body. The client reads the stream using the Fetch API's `ReadableStream`, parsing `0:`-prefixed lines to extract text tokens as they arrive.

Background deep analysis (categorisation, sentiment, entities) uses `generateText` (non-streaming) since it runs as a fire-and-forget background job and its results are fetched via polling.

---

## Alternatives Considered

| Option | Reason Rejected |
|--------|----------------|
| **Polling** (`GET /api/status` every N seconds) | User waits for full completion; no progressive display; additional load on DB |
| **Server-Sent Events (SSE)** | Requires separate SSE endpoint management; Vercel AI SDK's `toDataStreamResponse()` provides this out-of-the-box with less boilerplate |
| **WebSockets** | Overkill for unidirectional server→client streaming; requires persistent connection infrastructure not needed elsewhere |
| **Full response (no streaming)** | 5–15s blank loading screen; unacceptable UX |

---

## Consequences

**Positive:**
- Users see AI output begin within ~3 seconds of page fetch completing
- No additional infrastructure — works on Vercel's standard serverless functions
- `onFinish` callback provides token usage and complete text for DB persistence
- Vercel AI SDK handles stream framing, error propagation, and backpressure

**Negative / Trade-offs:**
- Client must implement stream parsing logic (reading `ReadableStream`, handling `0:` prefixed lines)
- `maxDuration = 60` must be set on the route to avoid Vercel's default 10s timeout
- Claude responds with JSON (`{ summary, key_insights }`); the stream contains raw JSON tokens mid-stream, so key insights are only extractable after streaming completes
- JS-disabled browsers cannot use the streaming UI (acceptable for this product)
