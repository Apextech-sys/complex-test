# Security Report — complex-test

**Date:** 2026-03-27  
**Reviewer:** Security Agent (w35-security)  
**Verdict:** ❌ FAIL — HIGH severity issue blocks deployment

---

## Summary

| Check | Status | Severity |
|---|---|---|
| API key exposure (ANTHROPIC_API_KEY) | ✅ PASS | — |
| Supabase keys (NEXT_PUBLIC_ anon only) | ✅ PASS | — |
| Input validation on all routes | ✅ PASS | — |
| SSRF mitigation on URL fetch | ❌ FAIL | **HIGH** |
| Error handling (no internal leakage) | ⚠️ PARTIAL | MEDIUM |
| .env.local in .gitignore | ✅ PASS | — |
| No hardcoded secrets in source | ✅ PASS | — |
| Content size limits (10k chars) | ✅ PASS | — |
| Timeout on URL fetch | ✅ PASS | — |

---

## Issues

### ❌ ISSUE-1 — SSRF: No internal IP/host blocking on URL fetch [HIGH — BLOCKS DEPLOY]

**File:** `src/app/api/analyse/route.ts` (line ~44–75)  
**Also:** `src/app/api/workflow/route.ts` (line ~70–82, fallback fetch)

Both routes fetch arbitrary user-supplied URLs with no SSRF mitigation. An attacker can submit:
- `http://127.0.0.1/` — loopback
- `http://169.254.169.254/latest/meta-data/` — AWS/GCP instance metadata (cloud credential theft)
- `http://192.168.x.x/admin` — internal network scanning
- `http://10.x.x.x/` — RFC1918 private ranges
- `http://0.0.0.0/` — platform-specific wildcard bypass

**Impact:** Full SSRF — attacker can probe internal services, exfiltrate cloud credentials (in cloud environments), or scan the internal network via the server.

**Fix required before deploy:**
```ts
import { isIP } from 'net';
import dns from 'dns/promises';

async function isSafeUrl(urlString: string): Promise<boolean> {
  const url = new URL(urlString);
  if (!['http:', 'https:'].includes(url.protocol)) return false;
  
  const hostname = url.hostname;
  // Block numeric IPs that are private/loopback/link-local
  const BLOCKED_PATTERNS = [
    /^127\./,
    /^0\./,
    /^10\./,
    /^172\.(1[6-9]|2\d|3[01])\./,
    /^192\.168\./,
    /^169\.254\./,
    /^::1$/,
    /^fc00:/i,
    /^fe80:/i,
    /^localhost$/i,
  ];
  if (BLOCKED_PATTERNS.some(r => r.test(hostname))) return false;
  
  // Also resolve DNS and check resolved IPs
  try {
    const { address } = await dns.lookup(hostname);
    if (BLOCKED_PATTERNS.some(r => r.test(address))) return false;
    if (isIP(hostname) && BLOCKED_PATTERNS.some(r => r.test(hostname))) return false;
  } catch {
    return false; // DNS resolution failure = unsafe
  }
  
  return true;
}
```
Apply before any `fetch(url, ...)` call in both routes.

---

### ⚠️ ISSUE-2 — Error leakage in /api/workflow response [MEDIUM]

**File:** `src/app/api/workflow/route.ts` (line 215)

The catch block returns raw internal error messages to the HTTP client:
```ts
return NextResponse.json(
  { success: false, error: `Workflow failed: ${message}` },
  { status: 500 }
);
```

Additionally, the `workflow_runs.error` column (populated with the raw message at line 204) is returned verbatim to clients via `GET /api/submissions/[id]` → `workflow_run: workflowRunData`.

**Impact:** Internal error details (DB errors, stack hints, internal hostnames) visible to any API consumer.

**Fix:**
```ts
// In catch block response:
return NextResponse.json({ success: false, error: 'Workflow processing failed' }, { status: 500 });

// For DB storage, store raw message internally but scrub from API response in /api/submissions/[id]:
const { error: _workflowError, ...safeWorkflowRun } = workflowRunData ?? {};
return NextResponse.json({ ..., workflow_run: safeWorkflowRun ?? null });
```

---

## Passed Checks (detail)

**API key exposure:** `ANTHROPIC_API_KEY` is server-only in `.env.local`, no `NEXT_PUBLIC_` prefix. Not present in any source file. ✅

**Supabase keys:** Only `NEXT_PUBLIC_SUPABASE_ANON_KEY` (anon role) is client-exposed. No service role key found anywhere. ✅

**Input validation:**
- `/api/analyse` — Zod schema `z.object({ url: z.string().url() })` ✅
- `/api/workflow` — Zod schema with `z.string().uuid()` for submissionId and `z.string().min(1)` for workflowRunId ✅
- `/api/submissions` — `limit` clamped via `Math.min(Number(...), 100)` ✅
- `/api/submissions/[id]` — UUID regex enforced before DB query ✅

**.env.local in .gitignore:** Pattern `.env*.local` present in `.gitignore` — covers `.env.local`. ✅

**No hardcoded secrets:** Grep across `src/` found no API keys, tokens, or passwords. ✅

**Content size limits:** 
- `/api/analyse`: `truncate(stripHtml(html))` defaults to `10_000` chars ✅
- `/api/workflow` fallback: `.slice(0, 10_000)` ✅

**Timeout handling:**
- `/api/analyse`: `setTimeout(() => controller.abort(), 10_000)` (10s) ✅
- `/api/workflow` fallback: `AbortSignal.timeout(30_000)` (30s) ✅

---

## Required Actions Before Deploy

| Priority | Action |
|---|---|
| **HIGH** | Implement SSRF IP-range blocking in `/api/analyse` and `/api/workflow` before any `fetch(url)` call |
| **MEDIUM** | Scrub raw error messages from `/api/workflow` HTTP response and from `workflow_run` data returned by `/api/submissions/[id]` |

---

**Verdict: ❌ FAIL** — Do not deploy until ISSUE-1 (SSRF) is resolved.
