// Small OPD helpers: calendar dates in IST, times of day, status colours and API error messages.
import { useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useCallback } from 'react';
import { isNetworkError, problemOf } from '@/api/problem';
import type { StatusTone } from '@/components/hms/StatusBadge';
import i18n from '@/i18n';

const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });

/** Today's date in IST, "YYYY-MM-DD" (the API's date format). */
export const todayIST = (now: Date = new Date()): string => ymd.format(now);

/** "YYYY-MM-DD" plus n days. */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "2027-01-04" → "04-01-2027" (DD-MM-YYYY, as every screen shows dates). */
export const showDate = (date: string): string => date.split('-').reverse().join('-');

/** "2027-01-04" → { weekday: "Mon", day: "04" } in the current language. */
export function dayParts(date: string, lng: string = i18n.language) {
  const d = new Date(`${date}T12:00:00+05:30`);
  return {
    weekday: new Intl.DateTimeFormat(lng === 'hi' ? 'hi-IN' : 'en-IN', {
      weekday: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(d),
    day: date.slice(8, 10),
  };
}

/** "14:30" → "02:30 PM" (12-hour, as every screen shows times). */
export function time12(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${String(hour).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h < 12 || h === 24 ? 'AM' : 'PM'}`;
}

export const appointmentTone: Record<string, StatusTone> = {
  BOOKED: 'info',
  CHECKED_IN: 'warning',
  IN_CONSULT: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
  NO_SHOW: 'danger',
};
export const visitTone: Record<string, StatusTone> = {
  WAITING: 'info',
  CALLED: 'warning',
  IN_CONSULT: 'warning',
  COMPLETED: 'success',
  NO_SHOW: 'danger',
};

/** Flags the counter can set; SENIOR (60+) and CHILD (under 5) come from the age by themselves. */
export const COUNTER_FLAGS = ['PREGNANT', 'DIVYANG', 'EMERGENCY'] as const;

/**
 * The message for a failed OPD call: our own text for the codes the screens know (opd.errors.<CODE>), otherwise the
 * API's detail. `values` fill placeholders such as {{times}} for SLOT_TAKEN.
 */
export function opdError(t: TFunction, error: unknown, values: Record<string, unknown> = {}): string {
  if (isNetworkError(error)) return t('errors.network');
  const problem = problemOf(error);
  if (!problem) return t('errors.generic');
  const key = `opd.errors.${problem.code}`;
  return i18n.exists(key) ? t(key, values) : problem.detail;
}

/** Refetches every OPD list on screen (slots, appointments, queues) after a change. */
export function useRefreshOpd() {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      queryClient.invalidateQueries({
        predicate: (q) => typeof q.queryKey[0] === 'string' && q.queryKey[0].startsWith('/opd'),
      }),
    [queryClient],
  );
}
