import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const category = searchParams.get('category');
  const limit = Math.min(Number(searchParams.get('limit') ?? 20), 100);
  const offset = Number(searchParams.get('offset') ?? 0);

  // If category filter is set, find matching submission IDs from deep_analysis first
  let submissionIds: string[] | null = null;
  if (category) {
    const { data: daRows, error: daError } = await supabase
      .from('deep_analysis')
      .select('submission_id, categories')
      .contains('categories', [category]);

    if (daError) {
      return NextResponse.json({ error: 'Failed to fetch submissions' }, { status: 500 });
    }

    submissionIds = (daRows ?? []).map((r: Record<string, unknown>) => r.submission_id as string);

    if (submissionIds.length === 0) {
      return NextResponse.json({ submissions: [], total: 0, limit, offset });
    }
  }

  // Build main query
  let query = supabase
    .from('submissions')
    .select(`
      id,
      url,
      title,
      status,
      created_at,
      deep_analysis (
        categories,
        sentiment,
        sentiment_confidence
      )
    `, { count: 'exact' })
    .order('created_at', { ascending: false });

  if (submissionIds) {
    query = query.in('id', submissionIds);
  }

  query = query.range(offset, offset + limit - 1);

  const { data, error, count } = await query;

  if (error) {
    return NextResponse.json({ error: 'Failed to fetch submissions' }, { status: 500 });
  }

  // Flatten the joined data
  const submissions = (data ?? [])
    .map((row: Record<string, unknown>) => {
      const da = Array.isArray(row.deep_analysis)
        ? (row.deep_analysis as Record<string, unknown>[])[0]
        : (row.deep_analysis as Record<string, unknown> | null);
      return {
        id: row.id,
        url: row.url,
        title: row.title,
        status: row.status,
        created_at: row.created_at,
        categories: da?.categories ?? null,
        sentiment: da?.sentiment ?? null,
        sentiment_confidence: da?.sentiment_confidence ?? null,
      };
    });

  return NextResponse.json({
    submissions,
    total: count ?? 0,
    limit,
    offset,
  });
}
