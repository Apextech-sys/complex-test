'use client';

import Link from 'next/link';
import { SubmissionListItem } from '@/types';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { CategoryChip } from '@/components/ui/CategoryChip';
import { SentimentBadge } from '@/components/ui/SentimentBadge';
import { Sentiment } from '@/types';

export function DashboardCard({ item }: { item: SubmissionListItem }) {
  const displayUrl = item.url.length > 60 ? item.url.slice(0, 60) + '...' : item.url;
  const categories = item.categories ?? [];
  const visibleCategories = categories.slice(0, 3);
  const overflowCount = categories.length - 3;

  return (
    <Link
      href={`/submission/${item.id}`}
      className="block p-4 border border-gray-200 rounded-lg hover:border-gray-300 hover:shadow-sm transition-all"
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <h3 className="text-sm font-medium text-gray-900 line-clamp-2">
          {item.title ?? 'Untitled'}
        </h3>
        <StatusBadge status={item.status} />
      </div>
      <p className="text-xs text-gray-500 truncate mb-3">{displayUrl}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {visibleCategories.map(cat => (
          <CategoryChip key={cat} category={cat} />
        ))}
        {overflowCount > 0 && (
          <span className="text-xs text-gray-400">+{overflowCount} more</span>
        )}
        {item.sentiment && (
          <SentimentBadge sentiment={item.sentiment as Sentiment} confidence={item.sentiment_confidence} />
        )}
      </div>
      <p className="text-xs text-gray-400 mt-2">
        {new Date(item.created_at).toLocaleDateString()}
      </p>
    </Link>
  );
}
