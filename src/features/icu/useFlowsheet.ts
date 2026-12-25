import { useState } from 'react';
import { useGetIcuFlowsheet } from '@/api/generated/icu/icu';
import type { IcuStay } from '@/api/generated/model';

const HOUR = 3_600_000;

/**
 * Fetches the flowsheet for the last `hours`. The window is counted back from when the screen opened (the API
 * always reads up to now), and never starts more than an hour before the ICU stay began.
 */
export function useFlowsheet(stay: IcuStay, hours: number) {
  const [openedAt] = useState(() => Date.now());
  const end = stay.closedAt ? new Date(stay.closedAt).getTime() : openedAt;
  const from = new Date(Math.max(end - hours * HOUR, new Date(stay.admittedAt).getTime() - HOUR)).toISOString();
  return useGetIcuFlowsheet(
    stay.id,
    { from, ...(stay.closedAt ? { to: stay.closedAt } : {}) },
    { query: { refetchInterval: 60_000 } },
  );
}
