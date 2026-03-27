import { NextRequest, NextResponse } from 'next/server';
import { generateText } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { supabase } from '@/lib/supabase';
import { SENTIMENT_ANALYSIS_PROMPT, ENTITY_EXTRACTION_PROMPT } from '@/constants/prompts';
import { safeFetch } from '@/lib/safe-fetch';
import { z } from 'zod';

export const maxDuration = 300;

const WorkflowSchema = z.object({
  submissionId: z.string().uuid(),
  workflowRunId: z.string().min(1),
});

export async function POST(req: NextRequest) {
  let submissionId: string | undefined;
  let workflowRunId: string | undefined;

  try {
    const body = await req.json();
    const parsed = WorkflowSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'submissionId and workflowRunId are required' },
        { status: 400 }
      );
    }

    submissionId = parsed.data.submissionId;
    workflowRunId = parsed.data.workflowRunId;

    // Step 1: record-start
    const { data: existing } = await supabase
      .from('workflow_runs')
      .select('status')
      .eq('workflow_run_id', workflowRunId)
      .single();

    if (existing?.status === 'complete') {
      return NextResponse.json({ success: true, workflowRunId });
    }

    await supabase.from('workflow_runs').upsert(
      {
        workflow_run_id: workflowRunId,
        submission_id: submissionId,
        status: 'started',
        step: 'record-start',
      },
      { onConflict: 'workflow_run_id' }
    );

    // Step 2: fetch-content
    await supabase
      .from('workflow_runs')
      .update({ status: 'fetching', step: 'fetch-content' })
      .eq('workflow_run_id', workflowRunId);

    const { data: submission } = await supabase
      .from('submissions')
      .select('id, url, content')
      .eq('id', submissionId)
      .single();

    if (!submission) {
      return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
    }

    let content = submission.content;
    if (!content) {
      const response = await safeFetch(submission.url, {
        signal: AbortSignal.timeout(30_000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; URLAnalyser/1.0)' },
      });
      if (!response.ok) {
        throw new Error(`Failed to fetch URL: HTTP ${response.status}`);
      }
      const html = await response.text();
      const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      const title = titleMatch?.[1]?.trim() ?? null;
      content = html
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 10_000);

      await supabase
        .from('submissions')
        .update({ title, content })
        .eq('id', submissionId);
    }

    // Step 3: analyse-sentiment
    await supabase
      .from('workflow_runs')
      .update({ status: 'analysing', step: 'analyse-sentiment' })
      .eq('workflow_run_id', workflowRunId);

    const sentimentStart = Date.now();
    const sentimentResult = await generateText({
      model: anthropic('claude-sonnet-4-5'),
      prompt: `${SENTIMENT_ANALYSIS_PROMPT}\n\nContent:\n${content}`,
    });
    const sentimentLatency = Date.now() - sentimentStart;

    let sentiment = 'neutral';
    let sentimentConfidence = 0.5;
    let categories: string[] = ['other'];
    try {
      const parsed = JSON.parse(sentimentResult.text);
      sentiment = parsed.sentiment ?? 'neutral';
      sentimentConfidence = Math.min(1, Math.max(0, Number(parsed.sentiment_confidence ?? 0.5)));
      categories = Array.isArray(parsed.categories) ? parsed.categories : ['other'];
    } catch {
      // Use fallback defaults
    }

    // Step 4: extract-entities
    await supabase
      .from('workflow_runs')
      .update({ status: 'extracting', step: 'extract-entities' })
      .eq('workflow_run_id', workflowRunId);

    const entitiesStart = Date.now();
    const entitiesResult = await generateText({
      model: anthropic('claude-sonnet-4-5'),
      prompt: `${ENTITY_EXTRACTION_PROMPT}\n\nContent:\n${content}`,
    });
    const entitiesLatency = Date.now() - entitiesStart;

    let entities = { people: [] as string[], companies: [] as string[], technologies: [] as string[] };
    try {
      const parsed = JSON.parse(entitiesResult.text);
      entities = {
        people: Array.isArray(parsed.people) ? parsed.people : [],
        companies: Array.isArray(parsed.companies) ? parsed.companies : [],
        technologies: Array.isArray(parsed.technologies) ? parsed.technologies : [],
      };
    } catch {
      // Use empty fallback
    }

    // Step 5: store-results
    await supabase
      .from('workflow_runs')
      .update({ status: 'categorising', step: 'store-results' })
      .eq('workflow_run_id', workflowRunId);

    await supabase.from('deep_analysis').upsert(
      {
        submission_id: submissionId,
        categories,
        sentiment,
        sentiment_confidence: sentimentConfidence,
        entities,
        model_used: 'claude-sonnet-4-5',
      },
      { onConflict: 'submission_id' }
    );

    await supabase.from('ai_usage_log').insert([
      {
        submission_id: submissionId,
        endpoint: '/api/workflow/sentiment',
        model: 'claude-sonnet-4-5',
        prompt_tokens: sentimentResult.usage?.inputTokens ?? null,
        completion_tokens: sentimentResult.usage?.outputTokens ?? null,
        total_tokens: sentimentResult.usage?.totalTokens ?? null,
        latency_ms: sentimentLatency,
      },
      {
        submission_id: submissionId,
        endpoint: '/api/workflow/entities',
        model: 'claude-sonnet-4-5',
        prompt_tokens: entitiesResult.usage?.inputTokens ?? null,
        completion_tokens: entitiesResult.usage?.outputTokens ?? null,
        total_tokens: entitiesResult.usage?.totalTokens ?? null,
        latency_ms: entitiesLatency,
      },
    ]);

    // Step 6: complete
    await supabase
      .from('submissions')
      .update({ status: 'complete' })
      .eq('id', submissionId);

    await supabase
      .from('workflow_runs')
      .update({ status: 'complete', step: 'complete', completed_at: new Date().toISOString() })
      .eq('workflow_run_id', workflowRunId);

    return NextResponse.json({ success: true, workflowRunId });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[workflow] Error:', message);

    if (workflowRunId) {
      await supabase
        .from('workflow_runs')
        .update({ status: 'error', error: message, completed_at: new Date().toISOString() })
        .eq('workflow_run_id', workflowRunId);
    }
    if (submissionId) {
      await supabase
        .from('submissions')
        .update({ status: 'error', error_message: message })
        .eq('id', submissionId);
    }

    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
