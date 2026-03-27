'use client';

import { useEffect } from 'react';
import { UrlForm } from '@/components/UrlForm';
import { StreamingResult } from '@/components/StreamingResult';
import { DeepAnalysisCard } from '@/components/DeepAnalysisCard';
import { DashboardCard } from '@/components/Dashboard/DashboardCard';
import { FilterBar } from '@/components/Dashboard/FilterBar';
import { useAnalyse } from '@/hooks/useAnalyse';
import { useDeepAnalysisPoll } from '@/hooks/useDeepAnalysisPoll';
import { useSubmissions } from '@/hooks/useSubmissions';
import { useCategories } from '@/hooks/useCategories';

export default function HomePage() {
  const {
    submissionId,
    status,
    summaryText,
    keyInsights,
    isStreaming,
    error,
    analyse,
  } = useAnalyse();

  const { deepAnalysis, loading: deepLoading, error: deepError } = useDeepAnalysisPoll(
    status === 'complete' ? submissionId : null
  );

  const categories = useCategories();

  const {
    submissions,
    isLoading: listLoading,
    activeCategory,
    setActiveCategory,
    loadMore,
    refresh,
    hasMore,
  } = useSubmissions();

  // Refresh submissions list when analysis completes
  useEffect(() => {
    if (status === 'complete') {
      refresh();
    }
  }, [status, refresh]);

  return (
    <main className="min-h-screen bg-white">
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-bold text-gray-900">URL Content Analyser</h1>
          <p className="text-sm text-gray-500 mt-1">
            Enter a URL to get an AI-powered analysis with streaming results
          </p>
        </div>

        {/* URL Form */}
        <UrlForm onSubmit={analyse} isLoading={isStreaming} />

        {/* Streaming Result */}
        <StreamingResult
          status={status}
          summaryText={summaryText}
          keyInsights={keyInsights}
          isStreaming={isStreaming}
          error={error}
        />

        {/* Deep Analysis */}
        {(status === 'complete' || deepLoading || deepError) && (
          <DeepAnalysisCard data={deepAnalysis} loading={deepLoading} error={deepError} />
        )}

        {/* Dashboard */}
        <div className="space-y-4 pt-4 border-t border-gray-200">
          <h2 className="text-lg font-semibold text-gray-900">Past Analyses</h2>
          <FilterBar activeCategory={activeCategory} onSelect={setActiveCategory} categories={categories} />

          {listLoading && submissions.length === 0 ? (
            <div className="text-sm text-gray-500">Loading...</div>
          ) : submissions.length === 0 ? (
            <div className="text-sm text-gray-500">No submissions yet. Analyse a URL to get started.</div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {submissions.map(item => (
                  <DashboardCard key={item.id} item={item} />
                ))}
              </div>
              {hasMore && (
                <button
                  onClick={loadMore}
                  disabled={listLoading}
                  className="w-full py-2 text-sm text-gray-600 hover:text-gray-900 transition-colors"
                >
                  {listLoading ? 'Loading...' : 'Load more'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
