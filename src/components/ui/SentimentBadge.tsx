'use client';

import clsx from 'clsx';
import { Sentiment } from '@/types';

const sentimentColors: Record<Sentiment, string> = {
  positive: 'bg-green-100 text-green-700',
  negative: 'bg-red-100 text-red-700',
  neutral: 'bg-gray-100 text-gray-700',
  mixed: 'bg-yellow-100 text-yellow-700',
};

export function SentimentBadge({ sentiment, confidence }: { sentiment: Sentiment; confidence?: number | null }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium', sentimentColors[sentiment])}>
      {sentiment}
      {confidence != null && (
        <span className="opacity-70">{(confidence * 100).toFixed(0)}%</span>
      )}
    </span>
  );
}
