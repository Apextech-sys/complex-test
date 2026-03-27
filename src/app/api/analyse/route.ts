import { streamText } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { supabase } from '@/lib/supabase';
import { SUMMARY_SYSTEM_PROMPT } from '@/constants/prompts';
import { stripHtml, extractTitle, truncate } from '@/lib/utils';
import { safeFetch } from '@/lib/safe-fetch';
import { z } from 'zod';

export const maxDuration = 60;

const AnalyseSchema = z.object({ url: z.string().url() });

export async function POST(req: Request) {
  const body = await req.json();
  const parsed = AnalyseSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json({ error: 'Invalid URL format' }, { status: 400 });
  }

  const { url } = parsed.data;

  // Insert submission
  const { data: submission, error: insertError } = await supabase
    .from('submissions')
    .insert({ url, status: 'pending' })
    .select('id')
    .single();

  if (insertError || !submission) {
    return Response.json({ error: 'Service temporarily unavailable' }, { status: 500 });
  }

  const submissionId = submission.id;

  // Fetch URL content
  await supabase
    .from('submissions')
    .update({ status: 'fetching' })
    .eq('id', submissionId);

  let pageTitle = '';
  let pageContent = '';

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10_000);

    const response = await safeFetch(url, {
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
    pageTitle = extractTitle(html, url);
    pageContent = truncate(stripHtml(html));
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
    return Response.json({ error: errorMessage, submissionId }, { status });
  }

  // Store fetched content
  await supabase
    .from('submissions')
    .update({ title: pageTitle, content: pageContent, status: 'analysing' })
    .eq('id', submissionId);

  // Stream AI analysis
  const startTime = Date.now();

  const result = streamText({
    model: anthropic('claude-sonnet-4-5'),
    system: SUMMARY_SYSTEM_PROMPT,
    messages: [{ role: 'user', content: pageContent }],
    onFinish: async ({ text, usage }) => {
      const latencyMs = Date.now() - startTime;

      let summary = text;
      let keyInsights: string[] = [];

      try {
        const parsed = JSON.parse(text);
        summary = parsed.summary ?? text;
        keyInsights = Array.isArray(parsed.key_insights) ? parsed.key_insights : [];
      } catch {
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
        prompt_tokens: usage.inputTokens,
        completion_tokens: usage.outputTokens,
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
      fetch(`${process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'}/api/workflow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submissionId, workflowRunId }),
      }).catch(err => console.error('[analyse] workflow trigger failed:', err));
    },
  });

  const streamResponse = result.toTextStreamResponse();
  // Clone into a new response so we can add the submission ID header
  const response = new Response(streamResponse.body, {
    headers: streamResponse.headers,
  });
  response.headers.set('X-Submission-Id', submissionId);
  return response;
}
