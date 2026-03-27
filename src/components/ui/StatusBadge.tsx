'use client';

import clsx from 'clsx';
import { SubmissionStatus } from '@/types';

const statusColors: Record<SubmissionStatus, string> = {
  pending: 'bg-gray-100 text-gray-700',
  fetching: 'bg-blue-100 text-blue-700',
  analysing: 'bg-purple-100 text-purple-700',
  complete: 'bg-green-100 text-green-700',
  error: 'bg-red-100 text-red-700',
};

export function StatusBadge({ status }: { status: SubmissionStatus }) {
  return (
    <span className={clsx('inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium', statusColors[status])}>
      {status}
    </span>
  );
}
