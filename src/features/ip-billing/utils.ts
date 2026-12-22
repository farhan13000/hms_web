// Inpatient billing (W13): small rules the screens share. No React here, so they are easy to test.
import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import type { BillingIpAccount, BillingIpAccountListItem, BillingIpChargeLine } from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import type { StatusTone } from '@/components/hms/StatusBadge';
import i18n from '@/i18n';

export const ACCOUNT_TONE: Record<BillingIpAccount['status'], StatusTone> = {
  OPEN: 'info',
  FINALISED: 'warning',
  SETTLED: 'success',
};

/** Where a charge came from, as the desk calls it ("Room & nursing", "Medicines" …); unknown sources show as sent. */
export function groupLabel(t: TFunction, group: string): string {
  const key = `ipBilling.group.${group}`;
  return i18n.exists(key) ? t(key) : group;
}

export type LineGroup = {
  key: string;
  lines: BillingIpChargeLine[];
  /** qty × rate of the lines, in paise (before package and GST, like the API's group amounts) */
  amount: number;
};

/** Lines grouped by a key, in the order the keys first appear (the API sends lines oldest first). */
function groupBy(
  lines: readonly BillingIpChargeLine[],
  keyOf: (l: BillingIpChargeLine) => string,
): LineGroup[] {
  const groups = new Map<string, LineGroup>();
  for (const l of lines) {
    const key = keyOf(l);
    const g = groups.get(key) ?? { key, lines: [], amount: 0 };
    g.lines.push(l);
    g.amount += l.amount; // integer paise: exact
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** The running bill by department (charge source). */
export const byGroup = (lines: readonly BillingIpChargeLine[]): LineGroup[] => groupBy(lines, (l) => l.group);

/** The running bill by day (the day each charge belongs to, from the API), oldest day first. */
export const byDay = (lines: readonly BillingIpChargeLine[]): LineGroup[] =>
  groupBy(lines, (l) => l.serviceDate).sort((a, b) => a.key.localeCompare(b.key));

/** "2027-01-04" → "04-01-2027" (the day is already IST: no time-zone maths). */
export const dayText = (isoDate: string): string => isoDate.split('-').reverse().join('-');

/** What the patient still has to pay (positive) or gets back (negative), from the API's summary. */
export const balanceKind = (summary: BillingIpAccount['summary']): 'due' | 'refund' | 'nil' =>
  summary.balance > 0 ? 'due' : summary.balance < 0 ? 'refund' : 'nil';

/** Draft bills of the account (made by "Make bill"; cancelled again when the package or company changes). */
export const draftsOf = (account: BillingIpAccount) =>
  account.invoices.filter((i) => i.status === 'DRAFT' && (i.kind === 'IP' || i.kind === 'CORPORATE'));

/** Final (numbered) bills of the account that still stand. */
export const finalsOf = (account: BillingIpAccount) =>
  account.invoices.filter((i) => i.status === 'FINAL' && (i.kind === 'IP' || i.kind === 'CORPORATE'));

/** The patient's own final bill, when it still has money due (paid at the bill page, then billing is cleared). */
export const patientDue = (account: BillingIpAccount) =>
  finalsOf(account).find((i) => i.kind === 'IP' && i.totals.due > 0) ?? null;

/** A fresh Idempotency-Key, made when a form opens (a double click sends the same key). */
export const newKey = (): string => crypto.randomUUID();

/** Reload everything the billing screens show after a change (accounts, bills, refunds, the IPD checklist). */
export const invalidateBilling = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (q) =>
      typeof q.queryKey[0] === 'string' &&
      (q.queryKey[0].startsWith('/billing/') || q.queryKey[0].startsWith('/ipd/')),
  });

/** The text for a failed call: our words for known codes (ipBilling.errors.<CODE>), else the API's. */
export function ipBillingErrorText(t: TFunction, error: unknown): string {
  if (isNetworkError(error)) return t('errors.network');
  const problem = problemOf(error);
  if (!problem) return t('errors.generic');
  const key = `ipBilling.errors.${problem.code}`;
  return i18n.exists(key) ? t(key) : problem.detail;
}

export const problemCode = (error: unknown): string | undefined => problemOf(error)?.code;

/** The open checklist items a 409 DISCHARGE_CHECKLIST_PENDING names (errors[].path). */
export function pendingItems(error: unknown): string[] {
  const problem = problemOf(error);
  if (problem?.code !== 'DISCHARGE_CHECKLIST_PENDING') return [];
  return (problem.errors ?? []).map((e) => e.path);
}

/** Does a row match what was typed (patient name, UHID, IP no. or bed)? Case does not matter. */
export function matchesSearch(a: BillingIpAccountListItem, text: string): boolean {
  const q = text.trim().toLowerCase();
  if (!q) return true;
  return [a.patient?.fullName, a.patient?.uhid, a.admission.ipNo, a.admission.bed?.code, a.corporate?.name]
    .filter(Boolean)
    .some((v) => v!.toLowerCase().includes(q));
}
