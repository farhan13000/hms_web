// Inpatient pharmacy (W12): small rules the screens share. No React here, so they are easy to test.
import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import type { PharmacyIndent, PharmacyIpOrder } from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import type { StatusTone } from '@/components/hms/StatusBadge';
import i18n from '@/i18n';

/** The pharmacy worklist refreshes this often, so a new STAT order shows within seconds. */
export const WORKLIST_POLL_MS = 5_000;
/** Ward receive and the returns queue refresh a little slower. */
export const WARD_POLL_MS = 15_000;

export type IndentPick = PharmacyIndent['lines'][number]['picks'][number];

export const INDENT_TONE: Record<PharmacyIndent['status'], StatusTone> = {
  RAISED: 'info',
  PICKED: 'info',
  CHECKED: 'info',
  DISPATCHED: 'warning',
  RECEIVED: 'success',
  PARTIAL: 'danger',
  CANCELLED: 'neutral',
};

export const PRIORITY_TONE: Record<string, StatusTone> = {
  STAT: 'danger',
  URGENT: 'warning',
  ROUTINE: 'neutral',
};

export const RETURN_TONE: Record<string, StatusTone> = {
  REQUESTED: 'warning',
  ACCEPTED: 'success',
  REJECTED: 'neutral',
};

/** STAT clock colour: red past the target, amber past the escalation time, else blue. */
export function statTone(o: Pick<PharmacyIpOrder, 'escalate' | 'overTarget'>): StatusTone {
  if (o.overTarget) return 'danger';
  if (o.escalate) return 'warning';
  return 'info';
}

/** "12 min" / "1 h 05 min" for a waiting time. */
export function waitText(t: TFunction, minutes: number): string {
  if (minutes < 60) return t('ipPharmacy.wait.min', { m: minutes });
  const h = Math.floor(minutes / 60);
  const m = String(minutes % 60).padStart(2, '0');
  return t('ipPharmacy.wait.hours', { h, m });
}

/**
 * Doses in 24 hours for a ward frequency, to suggest how much to issue. 1-0-1 → 2, TDS → 3, Q6H → 4, STAT / SOS → 1.
 * Only a suggestion: the pharmacist can change the quantity.
 */
export function dosesPerDay(frequency: string): number {
  const f = frequency.trim().toUpperCase().replace(/\s+/g, '');
  const pattern = /^(\d)(-\d){1,3}$/.exec(f);
  if (pattern)
    return Math.max(
      1,
      f.split('-').reduce((sum, d) => sum + Number(d), 0),
    );
  const every = /^Q(\d{1,2})H$/.exec(f);
  if (every) return Math.max(1, Math.floor(24 / Number(every[1])));
  return { OD: 1, HS: 1, BD: 2, TDS: 3, QID: 4 }[f] ?? 1;
}

/** The first issue quantity for an order: a day of doses, or one dose for STAT / SOS / PRN. */
export function suggestedQty(o: PharmacyIpOrder): number {
  const units = o.review?.unitsPerDose ?? 1;
  if (o.order.priority === 'STAT' || o.order.prn) return units;
  return units * dosesPerDay(o.order.frequency);
}

/** An order can go on an issue only when the pharmacist has verified it and it is still running. */
export const canIssue = (o: PharmacyIpOrder): boolean =>
  o.order.status === 'ACTIVE' && o.review?.status === 'VERIFIED';

/** Schedule X / NDPS drugs need a second person (witness) at dispatch, return and wastage. */
export const needsWitness = (schedules: string[]): boolean =>
  schedules.some((s) => s === 'X' || s === 'NDPS');

export const indentNeedsWitness = (indent: PharmacyIndent): boolean =>
  needsWitness(indent.lines.map((l) => l.item.schedule));

/**
 * Does a scanned code match a picked batch? The batch number, the drug's barcode or its item code all count
 * (labels differ between suppliers). Case and spaces do not matter.
 */
export function scanMatchesPick(
  code: string,
  pick: Pick<IndentPick, 'batchNo'>,
  item: { code: string; barcode: string | null },
): boolean {
  const c = code.trim().toUpperCase();
  if (!c) return false;
  return [pick.batchNo, item.code, item.barcode ?? ''].some((v) => v.trim().toUpperCase() === c);
}

/** The picks to send when the ward receives: only those that arrived short (the API takes the rest as in full). */
export function shortPicks(
  picks: { id: string; qty: number }[],
  received: Record<string, number>,
): { pickId: string; receivedQty: number }[] {
  return picks
    .filter((p) => received[p.id] !== undefined && received[p.id]! < p.qty)
    .map((p) => ({ pickId: p.id, receivedQty: Math.max(0, received[p.id]!) }));
}

/** Picks that arrived short and still wait for the pharmacy to restock them or write them off. */
export const unresolvedShort = (indent: PharmacyIndent): IndentPick[] =>
  indent.lines.flatMap((l) =>
    l.picks.filter((p) => p.receivedQty !== null && p.receivedQty < p.qty && p.resolution === null),
  );

/** Cancel is possible until the bag leaves the pharmacy. */
export const canCancel = (indent: PharmacyIndent): boolean =>
  indent.status === 'RAISED' || indent.status === 'PICKED' || indent.status === 'CHECKED';

/** Who the bag is for: the patient, else the receiving store. */
export function indentFor(indent: PharmacyIndent): string {
  if (indent.patient) return `${indent.patient.name} · ${indent.admission?.ipNo ?? indent.patient.uhid}`;
  return indent.toStore?.name ?? indent.ward?.name ?? '—';
}

/** Find a dispatched bag by its scanned label (the indent no.). */
export const findBag = (indents: PharmacyIndent[], code: string): PharmacyIndent | undefined => {
  const c = code.trim().toUpperCase();
  return indents.find((i) => i.indentNo.toUpperCase() === c);
};

/** A fresh Idempotency-Key, made when a form opens (a double click sends the same key). */
export const newKey = (): string => crypto.randomUUID();

/** Reload everything the inpatient pharmacy screens show after a change. */
export const invalidatePharmacyIp = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (q) =>
      typeof q.queryKey[0] === 'string' &&
      (q.queryKey[0].startsWith('/pharmacy/') || q.queryKey[0].startsWith('/stock/')),
  });

/** The text for a failed call: our words for known codes (ipPharmacy.errors.<CODE>), else the API's. */
export function ipErrorText(t: TFunction, error: unknown): string {
  if (isNetworkError(error)) return t('errors.network');
  const problem = problemOf(error);
  if (!problem) return t('errors.generic');
  const key = `ipPharmacy.errors.${problem.code}`;
  return i18n.exists(key) ? t(key) : problem.detail;
}

export const problemCode = (error: unknown): string | undefined => problemOf(error)?.code;
