import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { isNetworkError, problemOf } from '@/api/problem';
import type { StatusTone } from '@/components/hms/StatusBadge';

export const CATEGORIES = [
  'SURGICAL',
  'IMPLANT',
  'REAGENT',
  'LINEN',
  'HOUSEKEEPING',
  'STATIONERY',
  'ENGINEERING',
  'EQUIPMENT',
] as const;
export const TRACKING = ['NONE', 'BATCH', 'BATCH_EXPIRY', 'SERIAL'] as const;
export const REJECT_REASONS = ['SHELF_LIFE', 'DAMAGE', 'SPEC', 'TEMP', 'EXCESS'] as const;
export const LEVELS = [1, 2, 3, 4] as const;

/** Every materials screen reads under /materials: reload them all after a write. */
export const invalidateMaterials = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/materials') });

/** A known error code in plain words (materials.errors.*), else the API's own detail. */
export function matErrorText(t: TFunction, error: unknown): string {
  const problem = problemOf(error);
  if (problem && t(`materials.errors.${problem.code}`, { defaultValue: '' })) {
    return t(`materials.errors.${problem.code}`, { detail: problem.detail });
  }
  if (isNetworkError(error)) return t('errors.network');
  return problem?.detail ?? t('errors.generic');
}

/**
 * The approval level this person holds: the highest procurement.approve.lN (ADMIN holds every permission, so 4).
 * 0 = may not approve PRs or POs.
 */
export function myApprovalLevel(has: (code: string) => boolean): number {
  return [...LEVELS].reverse().find((l) => has(`procurement.approve.l${l}`)) ?? 0;
}

/** Shown in the inbox: waiting, not raised by me, and within my level (the API checks again). */
export function canDecide(
  doc: { required: { level: number }; raisedById: string | null | undefined },
  me: { id: string; level: number },
): boolean {
  return me.level >= doc.required.level && doc.raisedById !== me.id;
}

const TONES: Record<string, StatusTone> = {
  // vendors
  ACTIVE: 'success',
  PENDING_KYC: 'warning',
  BLOCKED: 'danger',
  // PR / PO / RFQ / indents
  SUBMITTED: 'warning',
  RAISED: 'warning',
  DRAFT: 'warning',
  APPROVED: 'info',
  SENT: 'info',
  ACKNOWLEDGED: 'info',
  OPEN: 'info',
  OPENED: 'info',
  PARTIAL: 'warning',
  ISSUED: 'info',
  IN_TRANSIT: 'info',
  AWARDED: 'success',
  RECEIVED: 'success',
  CLOSED: 'neutral',
  SHORT_CLOSED: 'neutral',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
  // invoices
  MATCHED: 'success',
  EXCEPTION: 'danger',
  PAID: 'success',
};
export const statusTone = (status: string): StatusTone => TONES[status] ?? 'neutral';

/** 3-way match result of an invoice line. */
export const matchTone = (result: string): StatusTone => (result === 'MATCHED' ? 'success' : 'danger');

/** Line value before GST in paise (integers only; the API works out GST and totals). */
export const lineValue = (qty: number, rate: number): number => qty * rate;

/** A positive whole number from a text box, else null. */
export function wholeNumber(text: string, min = 1): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= min ? n : null;
}

/** Serial numbers typed one per line or comma separated. */
export function splitSerials(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}
