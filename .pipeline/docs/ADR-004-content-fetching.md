# ADR-004: Server-Side URL Fetching with HTML-to-Text Extraction

**Status:** Accepted
**Date:** 2026-03-27
**Project:** Apextech-sys/complex-test

---

## Context

To analyse a URL's content, the application must retrieve and process the raw page text. The fetched content is then passed to Claude for summarisation and deep analysis. The solution must:
- Work reliably across a wide range of public web pages
- Avoid cross-origin (CORS) restrictions
- Extract clean, readable text without HTML markup noise
- Operate within Vercel's serverless function constraints (no persistent processes, no browser binaries in the default deployment)
- Complete within a reasonable time budget (target: < 10 seconds for the streaming path)

---

## Decision

Perform **server-side URL fetching** using the Node 18+ native `fetch()` API inside the Next.js API route (`/api/analyse`). After fetching:

1. Check `Content-Type` — reject non-HTML/text responses
2. Extract `<title>` tag content via regex
3. Strip `<script>`, `<style>`, and all other HTML tags via regex substitution
4. Collapse whitespace and truncate to **10,000 characters**
5. Store the cleaned text in `submissions.content`

A 10-second `AbortSignal.timeout` is applied to the `fetch()` call. User-Agent is set to `Mozilla/5.0 (compatible; URLAnalyser/1.0)` to avoid bot-blocking on common sites.

The background `/api/workflow` route re-uses `submissions.content` if already populated, or re-fetches with a 30-second timeout if not.

---

## Alternatives Considered

| Option | Reason Rejected |
|--------|----------------|
| **Client-side fetch** | Blocked by CORS on virtually all third-party sites; cannot work from browser |
| **`@mozilla/readability` (Readability.js)** | Better article extraction quality but adds a dependency and JSDOM overhead; regex stripping is sufficient for MVP |
| **Puppeteer / Playwright (headless browser)** | Handles JS-rendered content but requires a browser binary — incompatible with standard Vercel serverless functions; significant cold-start and memory overhead |
| **Third-party scraping service (e.g. Diffbot, ScrapingBee)** | External API cost and dependency; adds latency; unnecessary for MVP |

---

## Consequences

**Positive:**
- No CORS issues — all fetching happens on the server
- Zero additional dependencies — uses native Node 18 `fetch`
- Fast: regex-based stripping is near-instant even on large HTML documents
- Truncation to 10,000 characters keeps Claude prompt costs predictable
- Works well for standard server-rendered HTML pages (news articles, docs, blogs)

**Negative / Trade-offs:**
- **JS-rendered content is not captured**: Single-page applications (React, Vue, Angular) that render content client-side will return near-empty extracted text — the server receives the bare HTML shell
- Regex HTML stripping can miss edge cases (e.g. malformed tags, unusual encodings) — production hardening should consider `node-html-parser` or `cheerio`
- Some sites actively block server-side scrapers via User-Agent checks, Cloudflare, or IP-based restrictions — no workaround at MVP
- `<title>` extraction via regex is fragile for unusual title tag attributes, though sufficient for the majority of pages
