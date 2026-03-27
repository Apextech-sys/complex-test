'use client';

import clsx from 'clsx';

const categoryColors: Record<string, string> = {
  technology: 'bg-blue-100 text-blue-700',
  business: 'bg-green-100 text-green-700',
  science: 'bg-teal-100 text-teal-700',
  politics: 'bg-orange-100 text-orange-700',
  health: 'bg-pink-100 text-pink-700',
  entertainment: 'bg-yellow-100 text-yellow-700',
  sports: 'bg-indigo-100 text-indigo-700',
  education: 'bg-cyan-100 text-cyan-700',
  finance: 'bg-emerald-100 text-emerald-700',
  environment: 'bg-lime-100 text-lime-700',
  other: 'bg-gray-100 text-gray-700',
};

export function CategoryChip({ category }: { category: string }) {
  return (
    <span className={clsx('inline-flex items-center px-2 py-0.5 rounded text-xs font-medium', categoryColors[category] ?? categoryColors.other)}>
      {category}
    </span>
  );
}
