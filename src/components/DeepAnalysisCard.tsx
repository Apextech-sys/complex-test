'use client';

import { DeepAnalysis, Sentiment } from '@/types';
import { CategoryChip } from '@/components/ui/CategoryChip';
import { SentimentBadge } from '@/components/ui/SentimentBadge';

interface DeepAnalysisCardProps {
  data: DeepAnalysis | null;
  loading: boolean;
  error?: string | null;
}

function Skeleton() {
  return (
    <div className="animate-pulse space-y-3 p-4 border border-gray-200 rounded-lg">
      <div className="h-4 bg-gray-200 rounded w-1/3" />
      <div className="h-3 bg-gray-200 rounded w-1/2" />
      <div className="flex gap-2">
        <div className="h-6 bg-gray-200 rounded w-16" />
        <div className="h-6 bg-gray-200 rounded w-20" />
      </div>
      <div className="grid grid-cols-3 gap-4">
        <div className="space-y-2">
          <div className="h-3 bg-gray-200 rounded w-12" />
          <div className="h-3 bg-gray-200 rounded w-20" />
        </div>
        <div className="space-y-2">
          <div className="h-3 bg-gray-200 rounded w-16" />
          <div className="h-3 bg-gray-200 rounded w-24" />
        </div>
        <div className="space-y-2">
          <div className="h-3 bg-gray-200 rounded w-20" />
          <div className="h-3 bg-gray-200 rounded w-16" />
        </div>
      </div>
    </div>
  );
}

export function DeepAnalysisCard({ data, loading, error }: DeepAnalysisCardProps) {
  if (error) {
    return (
      <div className="p-4 border border-red-200 rounded-lg bg-red-50">
        <p className="text-sm text-red-600">Deep analysis unavailable</p>
      </div>
    );
  }
  if (loading && !data) return <Skeleton />;
  if (!data) return null;

  const entities = data.entities ?? { people: [], companies: [], technologies: [] };

  return (
    <div className="p-4 border border-gray-200 rounded-lg space-y-4">
      <h3 className="text-sm font-semibold text-gray-900">Deep Analysis</h3>

      {/* Categories */}
      {data.categories && data.categories.length > 0 && (
        <div>
          <p className="text-xs text-gray-500 mb-1">Categories</p>
          <div className="flex flex-wrap gap-1.5">
            {data.categories.map(cat => (
              <CategoryChip key={cat} category={cat} />
            ))}
          </div>
        </div>
      )}

      {/* Sentiment */}
      {data.sentiment && (
        <div>
          <p className="text-xs text-gray-500 mb-1">Sentiment</p>
          <SentimentBadge
            sentiment={data.sentiment as Sentiment}
            confidence={data.sentiment_confidence}
          />
        </div>
      )}

      {/* Entities */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <p className="text-xs text-gray-500 mb-1">People</p>
          {entities.people.length > 0 ? (
            <ul className="text-sm text-gray-700 space-y-0.5">
              {entities.people.map((p, i) => <li key={i}>{p}</li>)}
            </ul>
          ) : (
            <p className="text-xs text-gray-400">None identified</p>
          )}
        </div>
        <div>
          <p className="text-xs text-gray-500 mb-1">Companies</p>
          {entities.companies.length > 0 ? (
            <ul className="text-sm text-gray-700 space-y-0.5">
              {entities.companies.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          ) : (
            <p className="text-xs text-gray-400">None identified</p>
          )}
        </div>
        <div>
          <p className="text-xs text-gray-500 mb-1">Technologies</p>
          {entities.technologies.length > 0 ? (
            <ul className="text-sm text-gray-700 space-y-0.5">
              {entities.technologies.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          ) : (
            <p className="text-xs text-gray-400">None identified</p>
          )}
        </div>
      </div>
    </div>
  );
}
