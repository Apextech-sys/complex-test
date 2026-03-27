'use client';

import { useState, useEffect } from 'react';
import { DeepAnalysis, SubmissionDetailResponse } from '@/types';

export function useDeepAnalysisPoll(submissionId: string | null) {
  const [deepAnalysis, setDeepAnalysis] = useState<DeepAnalysis | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!submissionId) return;

    setLoading(true);
    setDeepAnalysis(null);

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/submissions/${submissionId}`);
        const data: SubmissionDetailResponse = await res.json();
        if (data.deep_analysis) {
          setDeepAnalysis(data.deep_analysis);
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

  return { deepAnalysis, loading };
}
