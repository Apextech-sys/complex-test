'use client';

import { createContext, useContext, useState, ReactNode } from 'react';
import { SubmissionStatus } from '@/types';

interface SubmissionContextValue {
  submissionId: string | null;
  setSubmissionId: (id: string | null) => void;
  status: SubmissionStatus | null;
  setStatus: (s: SubmissionStatus | null) => void;
}

const SubmissionContext = createContext<SubmissionContextValue | null>(null);

export function SubmissionProvider({ children }: { children: ReactNode }) {
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [status, setStatus] = useState<SubmissionStatus | null>(null);
  return (
    <SubmissionContext.Provider value={{ submissionId, setSubmissionId, status, setStatus }}>
      {children}
    </SubmissionContext.Provider>
  );
}

export function useSubmissionContext() {
  const ctx = useContext(SubmissionContext);
  if (!ctx) throw new Error('useSubmissionContext must be used within SubmissionProvider');
  return ctx;
}
