import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const { id } = params;

  if (!uuidRegex.test(id)) {
    return NextResponse.json({ error: 'Invalid submission ID format' }, { status: 400 });
  }

  const { data: submission, error } = await supabase
    .from('submissions')
    .select('*')
    .eq('id', id)
    .single();

  if (error || !submission) {
    return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
  }

  const { data: summaryData } = await supabase
    .from('ai_summaries')
    .select('*')
    .eq('submission_id', id)
    .single();

  const { data: deepAnalysisData } = await supabase
    .from('deep_analysis')
    .select('*')
    .eq('submission_id', id)
    .single();

  const { data: workflowRunData } = await supabase
    .from('workflow_runs')
    .select('*')
    .eq('submission_id', id)
    .order('started_at', { ascending: false })
    .limit(1)
    .single();

  // Sanitize workflow run error before returning to client
  let sanitizedWorkflowRun = workflowRunData ?? null;
  if (sanitizedWorkflowRun?.error) {
    sanitizedWorkflowRun = { ...sanitizedWorkflowRun, error: 'An error occurred during processing' };
  }

  // Sanitize submission error_message
  const sanitizedSubmission = { ...submission };
  if (sanitizedSubmission.error_message) {
    sanitizedSubmission.error_message = 'An error occurred during processing';
  }

  return NextResponse.json({
    submission: sanitizedSubmission,
    summary: summaryData ?? null,
    deep_analysis: deepAnalysisData ?? null,
    workflow_run: sanitizedWorkflowRun,
  });
}
