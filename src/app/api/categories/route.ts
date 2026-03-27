import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function GET() {
  const { data, error } = await supabase
    .from('deep_analysis')
    .select('categories');

  if (error) {
    return NextResponse.json({ categories: [] });
  }

  // Extract unique categories from all rows
  const categorySet = new Set<string>();
  for (const row of data ?? []) {
    const cats = row.categories;
    if (Array.isArray(cats)) {
      for (const cat of cats) {
        if (typeof cat === 'string') categorySet.add(cat);
      }
    }
  }

  const categories = Array.from(categorySet).sort();
  return NextResponse.json({ categories });
}
