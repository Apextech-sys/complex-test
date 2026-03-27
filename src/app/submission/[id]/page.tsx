'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { SubmissionDetailResponse } from '@/types';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { DeepAnalysisCard } from '@/components/DeepAnalysisCard';
import { CategoryChip } from '@/components/ui/CategoryChip';

export default function SubmissionDetailPage({ params }: { params: { id: string } }) {
  const [data, setData] = useState<SubmissionDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchData() {
      try {
        const res = await fetch(`/api/submissions/${params.id}`);
        if (!res.ok) {
          const err = await res.json();
          setError(err.error ?? 'Failed to load submission');
          return;
        }
        const json = await res.json();
        setData(json);
      } catch {
        setError('Failed to load submission');
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, [params.id]);

  if (loading) {
    return (
      <main className="min-h-screen bg-white">
        <div className="max-w-4xl mx-auto px-4 py-8">
          <p className="text-sm text-gray-500">Loading...</p>
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="min-h-screen bg-white">
        <div className="max-w-4xl mx-auto px-4 py-8">
          <Link href="/" className="text-sm text-gray-500 hover:text-gray-900 mb-4 inline-block">&larr; Back</Link>
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {error ?? 'Submission not found'}
          </div>
        </div>
      </main>
    );
  }

  const { submission, summary, deep_analysis } = data;

  return (
    <main className="min-h-screen bg-white">
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <Link href="/" className="text-sm text-gray-500 hover:text-gray-900 inline-block">&larr; Back to dashboard</Link>

        {/* Header */}
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="text-xl font-bold text-gray-900">{submission.title ?? 'Untitled'}</h1>
            <StatusBadge status={submission.status} />
          </div>
          <a href={submission.url} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 hover:underline break-all">
            {submission.url}
          </a>
          <p className="text-xs text-gray-400 mt-1">
            {new Date(submission.created_at).toLocaleString()}
          </p>
        </div>

        {/* Error */}
        {submission.error_message && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {submission.error_message}
          </div>
        )}

        {/* Summary */}
        {summary && (
          <div className="p-4 bg-gray-50 rounded-lg space-y-3">
            <h2 className="text-sm font-semibold text-gray-900">AI Summary</h2>
            {summary.summary && (
              <p className="text-sm text-gray-700 whitespace-pre-wrap">{summary.summary}</p>
            )}
            {summary.key_insights && summary.key_insights.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-gray-600 mb-1">Key Insights</h3>
                <ul className="list-disc list-inside space-y-1">
                  {summary.key_insights.map((insight, i) => (
                    <li key={i} className="text-sm text-gray-700">{insight}</li>
                  ))}
                </ul>
              </div>
            )}
            {summary.model_used && (
              <p className="text-xs text-gray-400">Model: {summary.model_used}</p>
            )}
          </div>
        )}

        {/* Deep Analysis */}
        <DeepAnalysisCard data={deep_analysis} loading={false} />

        {/* Workflow Status */}
        {data.workflow_run && (
          <div className="p-4 bg-gray-50 rounded-lg">
            <h2 className="text-sm font-semibold text-gray-900 mb-2">Workflow</h2>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <span className="text-gray-500">Status:</span>{' '}
                <span className="font-medium">{data.workflow_run.status}</span>
              </div>
              {data.workflow_run.step && (
                <div>
                  <span className="text-gray-500">Step:</span>{' '}
                  <span className="font-medium">{data.workflow_run.step}</span>
                </div>
              )}
              {data.workflow_run.error && (
                <div className="col-span-2 text-red-600">{data.workflow_run.error}</div>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
