// Insurance desk (W14): small rules the screens share. No React here, so they are easy to test.
import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import type {
  InsuranceClaimSummary,
  InsurancePreauth,
  InsurancePreauthActionAction,
  ListPreauths200Item,
} from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import type { StatusTone } from '@/components/hms/StatusBadge';
import i18n from '@/i18n';

export type PreauthStatus = InsurancePreauth['status'];
export type ClaimStatus = InsuranceClaimSummary['status'];

/** The board's columns, left to right (spec W4 queues). Final auth at discharge is the most urgent. */
export const BOARD_COLUMNS: readonly PreauthStatus[] = [
  'DRAFT',
  'SENT',
  'QUERY',
  'APPROVED',
  'ENHANCEMENT_SENT',
  'FINAL_SENT',
];
/** Columns that wait on the hospital or a discharge: shown first in colour. */
export const URGENT: readonly PreauthStatus[] = ['QUERY', 'FINAL_SENT'];

export const PREAUTH_TONE: Record<PreauthStatus, StatusTone> = {
  DRAFT: 'neutral',
  SENT: 'info',
  QUERY: 'warning',
  APPROVED: 'success',
  ENHANCEMENT_SENT: 'info',
  FINAL_SENT: 'warning',
  FINAL_APPROVED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};

export const CLAIM_TONE: Record<ClaimStatus, StatusTone> = {
  DRAFT: 'neutral',
  SUBMITTED: 'info',
  QUERY: 'warning',
  SETTLED: 'success',
  SHORT_PAID: 'warning',
  REJECTED: 'danger',
  APPEALED: 'info',
  WRITTEN_OFF: 'neutral',
  RECOVERED: 'neutral',
  CANCELLED: 'neutral',
};

/** Pre-auths in board columns, newest first in each; statuses not on the board are left out. */
export function boardColumns(
  items: readonly ListPreauths200Item[],
): Map<PreauthStatus, ListPreauths200Item[]> {
  const columns = new Map<PreauthStatus, ListPreauths200Item[]>(BOARD_COLUMNS.map((s) => [s, []]));
  const seen = new Set<string>();
  for (const p of items) {
    if (seen.has(p.id)) continue; // the same pre-auth can come in two lists while it moves
    seen.add(p.id);
    columns.get(p.status)?.push(p);
  }
  for (const list of columns.values()) list.sort((a, b) => lastStepAt(b).localeCompare(lastStepAt(a)));
  return columns;
}

/** When the pre-auth last moved (its newest event), ISO time. */
export const lastStepAt = (p: Pick<InsurancePreauth, 'events' | 'createdAt'>): string =>
  p.events.at(-1)?.at ?? p.createdAt;

/** Whole hours since an ISO time (for "waiting 5 h"). */
export const hoursSince = (iso: string, now = Date.now()): number =>
  Math.max(0, Math.floor((now - Date.parse(iso)) / 3_600_000));

/** Which actions a pre-auth can take now (mirrors the API's rules, so only possible buttons show). */
export function preauthActions(
  p: Pick<InsurancePreauth, 'status' | 'queryFrom'>,
): InsurancePreauthActionAction[] {
  switch (p.status) {
    case 'DRAFT':
      return ['submit', 'cancel'];
    case 'SENT':
      return ['approve', 'query', 'reject', 'cancel'];
    case 'QUERY':
      return p.queryFrom ? ['reply', 'reject', 'cancel'] : ['reject', 'cancel'];
    case 'APPROVED':
      return ['enhance', 'final', 'cancel'];
    case 'ENHANCEMENT_SENT':
      return ['approve', 'query'];
    case 'FINAL_SENT':
      return ['approve', 'query'];
    default:
      return [];
  }
}

/** Claim steps by status (the API decides; this only hides buttons that cannot work). */
export function claimActions(status: ClaimStatus): ('submit' | 'query' | 'reply' | 'reject' | 'appeal')[] {
  switch (status) {
    case 'DRAFT':
      return ['submit'];
    case 'SUBMITTED':
      return ['query', 'reject'];
    case 'QUERY':
      return ['reply', 'reject'];
    case 'APPEALED':
      return ['query', 'reject'];
    case 'SHORT_PAID':
    case 'REJECTED':
      return ['appeal'];
    default:
      return [];
  }
}
export const canSettle = (s: ClaimStatus) => ['SUBMITTED', 'QUERY', 'APPEALED', 'SHORT_PAID'].includes(s);
export const canCloseShortfall = (s: ClaimStatus) => s === 'SHORT_PAID' || s === 'REJECTED';

/** TDS the payer usually deducts on a gross amount (basis points, rounded down to the paisa). */
export const tdsOn = (gross: number, tdsBp: number): number => Math.floor((gross * tdsBp) / 10_000);

/** "ID_PROOF" → the desk's words when we have them, else "id proof". */
export function docLabel(t: TFunction, kind: string): string {
  const key = `insurance.docKind.${kind}`;
  return i18n.exists(key) ? t(key) : kind.replaceAll('_', ' ').toLowerCase();
}
/** Document kinds the desk picks from: the payer's lists first, then the common ones. */
export const COMMON_DOCS = [
  'ID_PROOF',
  'POLICY_CARD',
  'PRESCRIPTION',
  'INVESTIGATIONS',
  'DISCHARGE_SUMMARY',
  'OT_NOTES',
  'APPROVAL_LETTER',
  'OTHER',
] as const;
export function docKinds(...lists: readonly (readonly string[])[]): string[] {
  return [...new Set([...lists.flat(), ...COMMON_DOCS])].filter((k) => k !== 'FINAL_BILL');
}
export const DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
export const DOC_MAX_BYTES = 5 * 1024 * 1024;

/** "ID_PROOF, policy card" → ["ID_PROOF", "POLICY_CARD"] (what the payer form takes). */
export const parseDocList = (text: string): string[] => [
  ...new Set(
    text
      .split(/[,\n]/)
      .map((s) => s.trim().toUpperCase().replace(/\s+/g, '_'))
      .filter(Boolean),
  ),
];

/** The text for a failed call: our words for known codes (insurance.errors.<CODE>), else the API's. */
export function insuranceErrorText(t: TFunction, error: unknown): string {
  if (isNetworkError(error)) return t('errors.network');
  const problem = problemOf(error);
  if (!problem) return t('errors.generic');
  const key = `insurance.errors.${problem.code}`;
  const base = i18n.exists(key) ? t(key) : problem.detail;
  // missing documents: the API names the kinds in errors[]
  if (problem.code === 'PREAUTH_DOCS_MISSING' || problem.code === 'CLAIM_DOCS_MISSING') {
    const kinds = (problem.errors ?? []).map((e) => docLabel(t, e.path));
    return kinds.length ? `${base} ${kinds.join(', ')}` : base;
  }
  return base;
}

/** Reload what the insurance and billing screens show after a change. */
export const invalidateInsurance = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (q) =>
      typeof q.queryKey[0] === 'string' &&
      (q.queryKey[0].startsWith('/insurance') || q.queryKey[0].startsWith('/billing/')),
  });

/** Does a row match what was typed (patient name, UHID, payer, claim no.)? Case does not matter. */
export function matches(values: readonly (string | null | undefined)[], text: string): boolean {
  const q = text.trim().toLowerCase();
  if (!q) return true;
  return values.some((v) => !!v && v.toLowerCase().includes(q));
}
