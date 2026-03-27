'use client';

import clsx from 'clsx';

interface FilterBarProps {
  activeCategory: string | null;
  onSelect: (category: string | null) => void;
  categories: string[];
}

export function FilterBar({ activeCategory, onSelect, categories }: FilterBarProps) {
  return (
    <div className="flex flex-wrap gap-2">
      <button
        onClick={() => onSelect(null)}
        className={clsx(
          'px-3 py-1 rounded-full text-sm font-medium transition-colors',
          activeCategory === null
            ? 'bg-gray-900 text-white'
            : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
        )}
      >
        All
      </button>
      {categories.map(cat => (
        <button
          key={cat}
          onClick={() => onSelect(cat)}
          className={clsx(
            'px-3 py-1 rounded-full text-sm font-medium transition-colors capitalize',
            activeCategory === cat
              ? 'bg-gray-900 text-white'
              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          )}
        >
          {cat}
        </button>
      ))}
    </div>
  );
}
