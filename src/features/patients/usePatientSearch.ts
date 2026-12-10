import { keepPreviousData } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSearchPatients } from '@/api/generated/patients/patients';

/** Debounced value: what the user typed, 300 ms after the last key. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** The search hook with the 2-character minimum the API needs. */
export function usePatientSearch(text: string) {
  const q = useDebounced(text.trim());
  const enabled = q.length >= 2;
  const query = useSearchPatients(
    { q },
    { query: { enabled, placeholderData: keepPreviousData, staleTime: 10_000 } },
  );
  return { q, enabled, query, items: enabled ? (query.data?.items ?? []) : [] };
}
