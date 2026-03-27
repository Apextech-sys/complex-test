'use client';

import { useState, useEffect } from 'react';
import { DeepAnalysis, SubmissionDetailResponse } from '@/types';

export function useDeepAnalysisPoll(submissionId: string | null) {
  const [deepAnalysis, setDeepAnalysis] = useState<DeepAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!submissionId) return;

    setLoading(true);
    setDeepAnalysis(null);
    setError(null);
    let attempts = 0;

    const interval = setInterval(async () => {
      try {
        attempts++;
        const res = await fetch(`/api/submissions/${submissionId}`);
        const data: SubmissionDetailResponse = await res.json();
        if (data.deep_analysis) {
          setDeepAnalysis(data.deep_analysis);
          setLoading(false);
          clearInterval(interval);
        } else if (data.workflow_run?.status === 'error') {
          setError(data.workflow_run.error ?? 'Deep analysis failed');
          setLoading(false);
          clearInterval(interval);
        } else if (attempts >= 40) {
          setError('Deep analysis timed out');
          setLoading(false);
          clearInterval(interval);
        }
      } catch {
        // Silently retry
      }
    }, 3000);

    return () => {
      clearInterval(interval);
      setLoading(false);
    };
  }, [submissionId]);

  return { deepAnalysis, loading, error };
}
