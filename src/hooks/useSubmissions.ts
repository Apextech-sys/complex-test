'use client';

import { useState, useEffect, useCallback } from 'react';
import { SubmissionListItem } from '@/types';

export function useSubmissions() {
  const [submissions, setSubmissions] = useState<SubmissionListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const limit = 20;

  const fetchSubmissions = useCallback(async (cat: string | null, off: number, append = false) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (cat) params.set('category', cat);
      params.set('limit', String(limit));
      params.set('offset', String(off));

      const res = await fetch(`/api/submissions?${params}`);
      const data = await res.json();

      if (append) {
        setSubmissions(prev => [...prev, ...data.submissions]);
      } else {
        setSubmissions(data.submissions);
      }
      setTotal(data.total);
    } catch {
      // Silently fail
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    setOffset(0);
    fetchSubmissions(activeCategory, 0);
  }, [activeCategory, fetchSubmissions]);

  const loadMore = useCallback(() => {
    const newOffset = offset + limit;
    setOffset(newOffset);
    fetchSubmissions(activeCategory, newOffset, true);
  }, [offset, activeCategory, fetchSubmissions]);

  const refresh = useCallback(() => {
    setOffset(0);
    fetchSubmissions(activeCategory, 0);
  }, [activeCategory, fetchSubmissions]);

  return {
    submissions,
    total,
    isLoading,
    activeCategory,
    setActiveCategory,
    loadMore,
    refresh,
    hasMore: submissions.length < total,
  };
}
