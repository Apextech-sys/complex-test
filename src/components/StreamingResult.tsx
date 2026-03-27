'use client';

import { SubmissionStatus } from '@/types';
import { StatusBadge } from '@/components/ui/StatusBadge';

interface StreamingResultProps {
  status: SubmissionStatus | null;
  summaryText: string;
  keyInsights: string[];
  isStreaming: boolean;
  error: string | null;
}

export function StreamingResult({ status, summaryText, keyInsights, isStreaming, error }: StreamingResultProps) {
  if (!status && !error) return null;

  return (
    <div className="space-y-4">
      {/* Status */}
      {status && (
        <div className="flex items-center gap-2">
          <StatusBadge status={status} />
          {isStreaming && <span className="text-xs text-gray-500">Streaming...</span>}
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Streaming summary */}
      {summaryText && (
        <div className="p-4 bg-gray-50 rounded-lg">
          <h3 className="text-sm font-semibold text-gray-900 mb-2">Summary</h3>
          <p className="text-sm text-gray-700 whitespace-pre-wrap">
            {summaryText}
            {isStreaming && <span className="inline-block w-1.5 h-4 bg-gray-400 animate-pulse ml-0.5 align-text-bottom" />}
          </p>
        </div>
      )}

      {/* Key insights */}
      {keyInsights.length > 0 && (
        <div className="p-4 bg-gray-50 rounded-lg">
          <h3 className="text-sm font-semibold text-gray-900 mb-2">Key Insights</h3>
          <ul className="list-disc list-inside space-y-1">
            {keyInsights.map((insight, i) => (
              <li key={i} className="text-sm text-gray-700">{insight}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
