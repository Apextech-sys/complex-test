# AI Architecture — complex-test

**Author:** AI Specialist
**Date:** 2026-03-27
**Project:** Apextech-sys/complex-test
**Supabase Project:** fgajpdyyjzbumkdcpqpm (eu-west-2)

---

## 1. Overview

Streaming URL content analysis using **Vercel AI SDK** with **Anthropic Claude claude-sonnet-4-5**.

The AI layer has two distinct paths:

| Path | Endpoint | Method | Use Case |
|------|----------|--------|----------|
| **Streaming analysis** | `POST /api/analyse` | `streamText` | Real-time summary + key insights |
| **Background deep analysis** | `POST /api/workflow` | `generateText` | Categories, sentiment, entity extraction |

Both paths write to Supabase. All AI calls are tracked in `ai_usage_log`.

---

## 2. Dependencies

Add to `package.json`:

```json
{
  "dependencies": {
    "ai": "^3.x",
    "@ai-sdk/anthropic": "^0.x"
  }
}
```

Install:
```bash
npm install ai @ai-sdk/anthropic
```

**Do NOT install** the Anthropic SDK directly (`@anthropic-ai/sdk`) — the Vercel AI SDK wrapper handles the transport layer.

---

## 3. Streaming Endpoint: POST /api/analyse

**File:** `src/app/api/analyse/route.ts`

### 3.1 Full Request Flow

```
Client POST { url }
  │
  ▼
[1] Validate URL format (must start with http:// or https://)
  │
  ▼
[2] INSERT into submissions (status: 'pending')
    → Return submission_id immediately for client tracking
  │
  ▼
[3] UPDATE submissions SET status = 'fetching'
    Fetch URL content server-side:
    - fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': ... } })
    - Extract <title> from HTML
    - Strip HTML tags → plain text
    - Truncate to 10,000 characters
    UPDATE submissions SET title = ..., content = ..., status = 'analysing'
  │
  ▼
[4] streamText({
      model: anthropic('claude-sonnet-4-5'),
      system: <SUMMARY_SYSTEM_PROMPT>,
      messages: [{ role: 'user', content: extractedText }],
      onFinish: async ({ text, usage }) => {
        // Parse JSON from text
        // INSERT into ai_summaries
        // INSERT into ai_usage_log
        // UPDATE submissions SET status = 'complete'
        // Fire-and-forget: POST /api/workflow { submissionId, workflowRunId }
      }
    })
  │
  ▼
[5] return result.toDataStreamResponse()
```

### 3.2 Implementation Skeleton

```typescript
// src/app/api/analyse/route.ts
import { streamText } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export const maxDuration = 60; // Vercel Pro: 60s timeout

export async function POST(req: Request) {
  const { url } = await req.json();

  // --- Validation ---
  if (!url) return Response.json({ error: 'url is required' }, { status: 400 });
  if (!/^https?:\/\//i.test(url)) {
    return Response.json({ error: 'Invalid URL format' }, { status: 400 });
  }

  // --- [2] Insert submission ---
  const { data: submission, error: insertError } = await supabase
    .from('submissions')
    .insert({ url, status: 'pending' })
    .select('id')
    .single();

  if (insertError || !submission) {
    return Response.json({ error: 'Service temporarily unavailable' }, { status: 500 });
  }
  const submissionId = submission.id;

  // --- [3] Fetch URL content ---
  await supabase
    .from('submissions')
    .update({ status: 'fetching' })
    .eq('id', submissionId);

  let pageTitle = '';
  let pageContent = '';

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10_000);

    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; URLAnalyser/1.0)',
        'Accept': 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
      throw new Error('Non-HTML response');
    }

    const html = await response.text();

    // Extract title
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    pageTitle = titleMatch ? titleMatch[1].trim() : url;

    // Strip HTML tags → plain text
    pageContent = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 10_000);

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    const isTimeout = message.includes('abort') || message.includes('timeout');
    const errorMessage = isTimeout
      ? 'URL unreachable: Connection timed out'
      : message.startsWith('HTTP')
        ? `Failed to fetch URL: ${message}`
        : `URL unreachable: ${message}`;

    await supabase
      .from('submissions')
      .update({ status: 'error', error_message: errorMessage })
      .eq('id', submissionId);

    const status = isTimeout ? 503 : message.startsWith('HTTP') ? 422 : 503;
    return Response.json({ error: errorMessage }, { status });
  }

  // Store fetched content
  await supabase
    .from('submissions')
    .update({ title: pageTitle, content: pageContent, status: 'analysing' })
    .eq('id', submissionId);

  // --- [4] Stream AI analysis ---
  const startTime = Date.now();

  const result = streamText({
    model: anthropic('claude-sonnet-4-5'),
    system: SUMMARY_SYSTEM_PROMPT,
    messages: [{ role: 'user', content: pageContent }],
    onFinish: async ({ text, usage }) => {
      const latencyMs = Date.now() - startTime;

      // Parse JSON response
      let summary = text;
      let keyInsights: string[] = [];

      try {
        const parsed = JSON.parse(text);
        summary = parsed.summary ?? text;
        keyInsights = Array.isArray(parsed.key_insights) ? parsed.key_insights : [];
      } catch {
        // JSON parse failure: store raw text, log warning
        console.warn(`[analyse] JSON parse failed for submission ${submissionId}`);
        summary = text;
        keyInsights = [];
      }

      // Insert ai_summaries
      await supabase.from('ai_summaries').insert({
        submission_id: submissionId,
        summary,
        key_insights: keyInsights,
        model_used: 'claude-sonnet-4-5',
      });

      // Log token usage
      await supabase.from('ai_usage_log').insert({
        submission_id: submissionId,
        endpoint: '/api/analyse',
        model: 'claude-sonnet-4-5',
        prompt_tokens: usage.promptTokens,
        completion_tokens: usage.completionTokens,
        total_tokens: usage.totalTokens,
        latency_ms: latencyMs,
      });

      // Update submission status
      await supabase
        .from('submissions')
        .update({ status: 'complete' })
        .eq('id', submissionId);

      // Fire-and-forget: trigger background workflow
      const workflowRunId = `wf_${submissionId}_${Date.now()}`;
      fetch(`${process.env.NEXT_PUBLIC_APP_URL ?? ''}/api/workflow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submissionId, workflowRunId }),
      }).catch(err => console.error('[analyse] workflow trigger failed:', err));
    },
  });

  // --- [5] Return streaming response ---
  return result.toDataStreamResponse();
}
```

### 3.3 System Prompt — Summary + Key Insights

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

Store as a constant in the route file:

```typescript
const SUMMARY_SYSTEM_PROMPT = `You are an expert content analyst. Analyse the following web page content and provide:
1. A concise summary (2-4 paragraphs)
2. Key insights (5-8 bullet points of the most important takeaways)

Respond with ONLY a JSON object in this exact format:
{
  "summary": "...",
  "key_insights": ["insight 1", "insight 2", ...]
}

Do not include any text before or after the JSON object.`;
```

### 3.4 URL Content Fetching Strategy

| Concern | Implementation |
|---------|---------------|
| Timeout | `AbortSignal.timeout(10_000)` — 10 seconds |
| User-Agent | `Mozilla/5.0 (compatible; URLAnalyser/1.0)` |
| Redirects | `redirect: 'follow'` (Node fetch default, max 20 redirects) |
| Non-HTML | Check `Content-Type` header; reject non-HTML/text |
| HTML stripping | Remove `<script>`, `<style>`, all HTML tags via regex; collapse whitespace |
| Title extraction | Regex match on `<title>` tag |
| Content truncation | `.slice(0, 10_000)` after stripping |
| Encoding | Node 18+ `fetch` handles charset via headers automatically |

> **Note:** For MVP, regex-based HTML stripping is sufficient. If fidelity improves are needed later, consider `node-html-parser` (lightweight, no JSDOM overhead).

---

## 4. Background Deep Analysis: POST /api/workflow

**File:** `src/app/api/workflow/route.ts`

Uses `generateText` (non-streaming) — this is a background operation; the client polls for completion via `GET /api/submissions/[id]`.

### 4.1 Full Request Flow

```
POST { submissionId, workflowRunId }
  │
  ▼
[1] Validate inputs
  │
  ▼
[2] Idempotency check: SELECT from workflow_runs WHERE workflow_run_id = ?
    → If status = 'complete': return 200 immediately
    → If not exists: INSERT workflow_runs (status: 'started')
  │
  ▼
[3] Fetch submission content from submissions table
    UPDATE workflow_runs SET status = 'fetching'
  │
  ▼
[4] UPDATE workflow_runs SET status = 'analysing'
    generateText({
      model: anthropic('claude-sonnet-4-5'),
      system: DEEP_ANALYSIS_SYSTEM_PROMPT,
      prompt: submission.content
    })
  │
  ▼
[5] Parse JSON response
    UPDATE workflow_runs SET status = 'categorising'
    → Extract categories[]
    UPDATE workflow_runs SET status = 'extracting'
    → Extract entities, sentiment
  │
  ▼
[6] INSERT into deep_analysis {
      submission_id, categories, sentiment,
      sentiment_confidence, entities, model_used
    }
    INSERT into ai_usage_log (endpoint: '/api/workflow')
    UPDATE workflow_runs SET status = 'complete', completed_at = now()
    UPDATE submissions SET status = 'complete'  (if not already)
  │
  ▼
[7] Return { success: true, workflowRunId }
```

### 4.2 Implementation Skeleton

```typescript
// src/app/api/workflow/route.ts
import { generateText } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export const maxDuration = 60;

export async function POST(req: Request) {
  const { submissionId, workflowRunId } = await req.json();

  if (!submissionId) return Response.json({ error: 'submissionId is required' }, { status: 400 });
  if (!workflowRunId) return Response.json({ error: 'workflowRunId is required' }, { status: 400 });

  // --- Idempotency check ---
  const { data: existing } = await supabase
    .from('workflow_runs')
    .select('id, status')
    .eq('workflow_run_id', workflowRunId)
    .single();

  if (existing?.status === 'complete') {
    return Response.json({ success: true, workflowRunId });
  }

  // --- Insert or re-use workflow run record ---
  if (!existing) {
    const { error: wfInsertError } = await supabase.from('workflow_runs').insert({
      workflow_run_id: workflowRunId,
      submission_id: submissionId,
      status: 'started',
    });
    if (wfInsertError) {
      return Response.json({ error: 'Workflow failed: DB error' }, { status: 500 });
    }
  }

  // --- Fetch submission content ---
  const { data: submission } = await supabase
    .from('submissions')
    .select('id, content, url, title')
    .eq('id', submissionId)
    .single();

  if (!submission) {
    return Response.json({ error: 'Submission not found' }, { status: 404 });
  }

  await supabase
    .from('workflow_runs')
    .update({ status: 'analysing', step: 'deep_analysis' })
    .eq('workflow_run_id', workflowRunId);

  const startTime = Date.now();

  try {
    const { text, usage } = await generateText({
      model: anthropic('claude-sonnet-4-5'),
      system: DEEP_ANALYSIS_SYSTEM_PROMPT,
      prompt: submission.content ?? submission.url,
    });

    const latencyMs = Date.now() - startTime;

    // --- Parse response ---
    let categories: string[] = [];
    let sentiment = 'neutral';
    let sentimentConfidence = 0.5;
    let entities = { people: [], companies: [], technologies: [] };

    try {
      const parsed = JSON.parse(text);
      categories = Array.isArray(parsed.categories) ? parsed.categories : [];
      sentiment = parsed.sentiment ?? 'neutral';
      sentimentConfidence = typeof parsed.sentiment_confidence === 'number'
        ? parsed.sentiment_confidence
        : 0.5;
      entities = parsed.entities ?? { people: [], companies: [], technologies: [] };
    } catch {
      console.warn(`[workflow] JSON parse failed for submission ${submissionId}`);
    }

    await supabase
      .from('workflow_runs')
      .update({ status: 'categorising', step: 'insert_deep_analysis' })
      .eq('workflow_run_id', workflowRunId);

    // --- Insert deep_analysis ---
    await supabase.from('deep_analysis').insert({
      submission_id: submissionId,
      categories,
      sentiment,
      sentiment_confidence: sentimentConfidence,
      entities,
      model_used: 'claude-sonnet-4-5',
    });

    // --- Log token usage ---
    await supabase.from('ai_usage_log').insert({
      submission_id: submissionId,
      endpoint: '/api/workflow',
      model: 'claude-sonnet-4-5',
      prompt_tokens: usage.promptTokens,
      completion_tokens: usage.completionTokens,
      total_tokens: usage.totalTokens,
      latency_ms: latencyMs,
    });

    // --- Complete workflow ---
    await supabase
      .from('workflow_runs')
      .update({ status: 'complete', step: null, completed_at: new Date().toISOString() })
      .eq('workflow_run_id', workflowRunId);

    return Response.json({ success: true, workflowRunId });

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    await supabase
      .from('workflow_runs')
      .update({ status: 'error', error: message, completed_at: new Date().toISOString() })
      .eq('workflow_run_id', workflowRunId);
    await supabase
      .from('submissions')
      .update({ status: 'error', error_message: `Workflow failed: ${message}` })
      .eq('id', submissionId);

    return Response.json({ error: `Workflow failed: ${message}` }, { status: 500 });
  }
}
```

### 4.3 System Prompt — Deep Analysis

```
Analyse the following content in detail. Provide:
1. Categories (from: technology, business, science, politics, health, entertainment, sports, education, finance, environment)
2. Overall sentiment with confidence score
3. Named entities

Respond with ONLY a JSON object in this exact format:
{
  "categories": ["category1"],
  "sentiment": "positive|negative|neutral|mixed",
  "sentiment_confidence": 0.85,
  "entities": {
    "people": ["Name 1"],
    "companies": ["Company 1"],
    "technologies": ["Tech 1"]
  }
}

Do not include any text before or after the JSON object.
```

Store as constant:

```typescript
const DEEP_ANALYSIS_SYSTEM_PROMPT = `Analyse the following content in detail. Provide:
1. Categories (from: technology, business, science, politics, health, entertainment, sports, education, finance, environment)
2. Overall sentiment with confidence score
3. Named entities

Respond with ONLY a JSON object in this exact format:
{
  "categories": ["category1"],
  "sentiment": "positive|negative|neutral|mixed",
  "sentiment_confidence": 0.85,
  "entities": {
    "people": ["Name 1"],
    "companies": ["Company 1"],
    "technologies": ["Tech 1"]
  }
}

Do not include any text before or after the JSON object.`;
```

---

## 5. Client Integration — Streaming Display

**File:** `src/hooks/useAnalyse.ts` (or inline in the page component)

### 5.1 Streaming Fetch Pattern

```typescript
// Initiate analysis and stream response
async function analyseUrl(url: string) {
  setStatus('pending');
  setSummaryText('');
  setKeyInsights([]);

  const response = await fetch('/api/analyse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });

  if (!response.ok || !response.body) {
    const err = await response.json();
    setError(err.error);
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let accumulated = '';

  setStatus('analysing');

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value, { stream: true });
    accumulated += chunk;

    // The Vercel AI SDK streams data: prefix lines
    // Parse text chunks for display
    const lines = accumulated.split('\n');
    for (const line of lines) {
      if (line.startsWith('0:')) {
        // Text token from streamText
        const token = JSON.parse(line.slice(2));
        setSummaryText(prev => prev + token);
      }
    }
  }

  // After stream completes: parse the accumulated JSON
  try {
    const jsonMatch = accumulated.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      setKeyInsights(parsed.key_insights ?? []);
      // Final summary is now fully rendered
    }
  } catch {
    // Summary text already displayed; key insights unavailable
    setKeyInsights([]);
  }

  setStatus('complete');
}
```

### 5.2 Polling for Deep Analysis

After the streaming summary completes, poll `GET /api/submissions/[id]` every 3 seconds until `deep_analysis` is populated:

```typescript
useEffect(() => {
  if (status !== 'complete' || !submissionId) return;

  const interval = setInterval(async () => {
    const res = await fetch(`/api/submissions/${submissionId}`);
    const data = await res.json();
    if (data.deep_analysis) {
      setDeepAnalysis(data.deep_analysis);
      clearInterval(interval);
    }
  }, 3000);

  return () => clearInterval(interval);
}, [status, submissionId]);
```

---

## 6. Token Usage Tracking

Every AI call (both `/api/analyse` and `/api/workflow`) inserts a row into `ai_usage_log` using the `usage` object returned by the Vercel AI SDK's `onFinish` callback (streaming) or the return value of `generateText`.

### Schema mapping

| AI SDK field | DB column |
|-------------|-----------|
| `usage.promptTokens` | `prompt_tokens` |
| `usage.completionTokens` | `completion_tokens` |
| `usage.totalTokens` | `total_tokens` |
| `Date.now() - startTime` (ms) | `latency_ms` |
| `'claude-sonnet-4-5'` (literal) | `model` |
| `'/api/analyse'` or `'/api/workflow'` | `endpoint` |
| submission UUID | `submission_id` |

### Supabase insert

```typescript
await supabase.from('ai_usage_log').insert({
  submission_id: submissionId,
  endpoint: '/api/analyse',   // or '/api/workflow'
  model: 'claude-sonnet-4-5',
  prompt_tokens: usage.promptTokens,
  completion_tokens: usage.completionTokens,
  total_tokens: usage.totalTokens,
  latency_ms: latencyMs,
});
```

> Token data is available in `onFinish` for streaming; in the return value for `generateText`.

---

## 7. Error Handling

### 7.1 Error Decision Table

| Scenario | DB Action | HTTP Response | UI Action |
|----------|-----------|---------------|-----------|
| URL fetch timeout (10s) | `status='error'`, `error_message='URL unreachable: Connection timed out'` | 503 | Show error + "Try again" |
| URL fetch non-2xx | `status='error'`, `error_message='Failed to fetch URL: HTTP <code>'` | 422 | Show error + "Try again" |
| Non-HTML content | `status='error'`, `error_message='URL unreachable: Non-HTML response'` | 503 | Show error |
| Claude API error | `status='error'`, `error_message='AI analysis failed'` | 500 | "AI analysis failed. Please try again." |
| Claude 429 rate limit | Retry 3× with exponential backoff (1s, 2s, 4s) | 500 if all fail | Same as API error |
| JSON parse failure | Save raw text as `summary`, `key_insights=[]`, log warning | 200 (stream continues) | Show raw summary, no insights |
| Workflow trigger fail | Silent (fire-and-forget) — Deep Analysis card shows skeleton | — | Skeleton stays, no crash |
| Deep analysis JSON fail | `categories=[]`, `sentiment='neutral'`, `entities={}` | 200 | Partial deep analysis shown |
| Workflow DB error | `workflow_runs.status='error'` | 500 | "Deep analysis unavailable" |

### 7.2 Retry Logic for Claude 429

```typescript
async function callWithRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      const isRateLimit = err instanceof Error && err.message.includes('429');
      if (!isRateLimit || attempt === maxRetries - 1) throw err;
      await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, attempt)));
    }
  }
  throw new Error('Max retries exceeded');
}
```

---

## 8. Environment Variables

All required in `.env.local` (and Vercel project settings):

| Variable | Scope | Description |
|----------|-------|-------------|
| `ANTHROPIC_API_KEY` | **Server-side only** | Anthropic API key — never expose to client |
| `NEXT_PUBLIC_SUPABASE_URL` | Client + Server | `https://fgajpdyyjzbumkdcpqpm.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client + Server | Supabase anon key (see SCHEMA_REPORT.md) |
| `NEXT_PUBLIC_APP_URL` | Server | Base URL for internal API calls (e.g. `https://your-app.vercel.app`) |

> **Security:** `ANTHROPIC_API_KEY` must never appear in any `NEXT_PUBLIC_` variable. The Vercel AI SDK reads it server-side only via `process.env.ANTHROPIC_API_KEY`.

---

## 9. Vercel Configuration

### 9.1 Route Timeouts

Both AI routes need extended timeouts (Vercel Pro):

```typescript
// At top of each route file:
export const maxDuration = 60; // seconds
```

### 9.2 `next.config.ts` (if needed)

No special AI SDK config required. Standard Next.js App Router is sufficient.

---

## 10. File Structure

```
src/
├── app/
│   └── api/
│       ├── analyse/
│       │   └── route.ts          ← streamText endpoint
│       ├── workflow/
│       │   └── route.ts          ← generateText background analysis
│       ├── submissions/
│       │   ├── route.ts          ← GET list
│       │   └── [id]/
│       │       └── route.ts      ← GET detail
├── lib/
│   └── supabase.ts               ← shared Supabase client
├── hooks/
│   └── useAnalyse.ts             ← streaming fetch + polling hook
└── constants/
    └── prompts.ts                ← SUMMARY_SYSTEM_PROMPT, DEEP_ANALYSIS_SYSTEM_PROMPT
```

---

## 11. Sequence Diagram

```
Client          /api/analyse         Anthropic       Supabase        /api/workflow
  │                  │                   │               │                 │
  │─POST {url}──────►│                   │               │                 │
  │                  │──INSERT pending──►│               │                 │
  │                  │──fetch(url)──────►│               │                 │
  │                  │──UPDATE fetching─►│               │                 │
  │                  │◄──HTML content────│               │                 │
  │                  │──UPDATE analysing►│               │                 │
  │                  │──streamText──────────────────────►│                 │
  │◄──stream tokens──│◄─────────────────────────────────│                 │
  │◄──stream tokens──│◄─────────────────────────────────│                 │
  │                  │─────── onFinish ──────────────────│                 │
  │                  │──INSERT ai_summaries─────────────►│                 │
  │                  │──INSERT ai_usage_log─────────────►│                 │
  │                  │──UPDATE complete─────────────────►│                 │
  │                  │──POST {submissionId}──────────────────────────────►│
  │◄──stream end─────│                   │               │                 │
  │                  │                   │               │                 │
  │  (polls /api/submissions/[id])        │               │                 │
  │                  │                   │               │──INSERT wf_run─►│
  │                  │                   │               │──generateText──►│
  │                  │                   │◄──response────│                 │
  │                  │                   │──INSERT deep_analysis──────────►│
  │                  │                   │──INSERT ai_usage_log───────────►│
  │                  │                   │──UPDATE wf complete────────────►│
  │◄──deep_analysis populated (poll)─────│               │                 │
```

---

*End of AI_ARCHITECTURE.md*
