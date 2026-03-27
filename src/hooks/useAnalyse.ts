'use client';

import { useState, useCallback } from 'react';
import { SubmissionStatus } from '@/types';

export function useAnalyse() {
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [status, setStatus] = useState<SubmissionStatus | null>(null);
  const [summaryText, setSummaryText] = useState('');
  const [keyInsights, setKeyInsights] = useState<string[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const analyse = useCallback(async (url: string) => {
    setStatus('pending');
    setSummaryText('');
    setKeyInsights([]);
    setError(null);
    setIsStreaming(true);
    setSubmissionId(null);

    try {
      const response = await fetch('/api/analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });

      if (!response.ok || !response.body) {
        const err = await response.json();
        setError(err.error ?? 'Analysis failed');
        setStatus('error');
        setIsStreaming(false);
        if (err.submissionId) setSubmissionId(err.submissionId);
        return;
      }

      // Extract submission ID from header
      const sid = response.headers.get('X-Submission-Id');
      if (sid) setSubmissionId(sid);

      setStatus('analysing');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        fullText += chunk;
        setSummaryText(fullText);
      }

      // After stream: try to parse JSON for structured data
      try {
        const jsonMatch = fullText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (parsed.summary) setSummaryText(parsed.summary);
          if (Array.isArray(parsed.key_insights)) setKeyInsights(parsed.key_insights);
        }
      } catch {
        // Summary text already displayed
      }

      setStatus('complete');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed');
      setStatus('error');
    } finally {
      setIsStreaming(false);
    }
  }, []);

  return {
    submissionId,
    status,
    summaryText,
    keyInsights,
    isStreaming,
    error,
    analyse,
    setSubmissionId,
  };
}
