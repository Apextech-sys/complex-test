'use client';

import { useState, useEffect } from 'react';

export function useCategories() {
  const [categories, setCategories] = useState<string[]>([]);

  useEffect(() => {
    async function fetchCategories() {
      try {
        const res = await fetch('/api/categories');
        const data = await res.json();
        if (Array.isArray(data.categories)) {
          setCategories(data.categories);
        }
      } catch {
        // Fall back to empty
      }
    }
    fetchCategories();
  }, []);

  return categories;
}
