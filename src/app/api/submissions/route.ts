import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const category = searchParams.get('category');
  const limit = Math.min(Number(searchParams.get('limit') ?? 20), 100);
  const offset = Number(searchParams.get('offset') ?? 0);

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
    `)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  const { data, error } = await query;

  if (error) {
    return NextResponse.json({ error: 'Failed to fetch submissions' }, { status: 500 });
  }

  // Flatten the joined data and apply category filter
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
    })
    .filter((item: Record<string, unknown>) => {
      if (!category) return true;
      const cats = item.categories;
      return Array.isArray(cats) && (cats as string[]).includes(category);
    });

  // Get total count
  const { count } = await supabase
    .from('submissions')
    .select('id', { count: 'exact', head: true });

  return NextResponse.json({
    submissions,
    total: count ?? 0,
    limit,
    offset,
  });
}
