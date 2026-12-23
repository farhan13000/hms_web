// Laboratory (W15): small rules the lab screens share. No React here, so they are easy to test.
import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import type {
  EnterLabResultsBodyEntriesItem,
  LabAuthoriseRow,
  LabOrder,
  LabOrderItem,
  LabQcMaterial,
  LabQcRun,
  LabResult,
  LabSample,
  LabWorklistRow,
} from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import type { StatusTone } from '@/components/hms/StatusBadge';
import i18n from '@/i18n';

export type Flag = LabResult['flag'];
export type ItemStatus = LabOrderItem['status'];
export type SampleStatus = LabSample['status'];
export type Container = LabSample['container'];
export type Department = LabOrderItem['test']['department'];
export type Priority = LabOrder['priority'];

/** Departments that have a bench (worklist) in A16 (microbiology and histopathology come later). */
export const BENCHES: readonly Department[] = ['BIOCHEM', 'HAEM', 'COAG', 'IMMUNO', 'CLIN_PATH', 'MOLECULAR'];
export const DEPARTMENTS: readonly Department[] = [
  'BIOCHEM',
  'HAEM',
  'COAG',
  'IMMUNO',
  'MICRO',
  'HISTO',
  'CYTO',
  'CLIN_PATH',
  'MOLECULAR',
];

/** CLSI order of draw (spec W1): citrate first; non-blood containers last. Same order as the API. */
export const DRAW_ORDER: readonly Container[] = [
  'CITRATE',
  'SST',
  'PLAIN',
  'HEPARIN',
  'EDTA',
  'FLUORIDE',
  'URINE_CUP',
  'STOOL_CUP',
  'STERILE',
  'OTHER',
];

/** Cap colour of each tube (the colour the phlebotomist picks up), as a CSS colour and its name key. */
export const TUBE_COLOUR: Record<Container, { css: string; key: string }> = {
  CITRATE: { css: '#3b82f6', key: 'blue' },
  SST: { css: '#d4a017', key: 'gold' },
  PLAIN: { css: '#dc2626', key: 'red' },
  HEPARIN: { css: '#16a34a', key: 'green' },
  EDTA: { css: '#8b5cf6', key: 'lavender' },
  FLUORIDE: { css: '#6b7280', key: 'grey' },
  URINE_CUP: { css: '#facc15', key: 'yellow' },
  STOOL_CUP: { css: '#92400e', key: 'brown' },
  STERILE: { css: '#ffffff', key: 'white' },
  OTHER: { css: '#e5e7eb', key: 'other' },
};

/** Tubes in the order they are drawn. */
export const byDrawOrder = <T extends { container: Container }>(tubes: readonly T[]): T[] =>
  [...tubes].sort((a, b) => DRAW_ORDER.indexOf(a.container) - DRAW_ORDER.indexOf(b.container));

export const FLAG_TONE: Record<Flag, StatusTone> = {
  N: 'neutral',
  L: 'warning',
  H: 'warning',
  LL: 'danger',
  HH: 'danger',
  A: 'warning',
};
export const isCriticalFlag = (f: Flag) => f === 'LL' || f === 'HH';

export const ITEM_TONE: Record<ItemStatus, StatusTone> = {
  ORDERED: 'neutral',
  COLLECTED: 'info',
  RECEIVED: 'info',
  RESULTED: 'warning',
  VERIFIED: 'warning',
  AUTHORISED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};
export const SAMPLE_TONE: Record<SampleStatus, StatusTone> = {
  LABELLED: 'neutral',
  COLLECTED: 'info',
  NOT_COLLECTED: 'warning',
  RECEIVED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};
export const PRIORITY_TONE: Record<Priority, StatusTone> = {
  STAT: 'danger',
  URGENT: 'warning',
  ROUTINE: 'neutral',
};
const PRIORITY_RANK: Record<Priority, number> = { STAT: 0, URGENT: 1, ROUTINE: 2 };
export const byPriority = <T extends { priority: Priority }>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);

/** "3.5 – 5", "< 200", "> 40", the text, or "" (same as the report). */
export function referenceText(low: number | null, high: number | null, text: string | null): string {
  if (text) return text;
  if (low !== null && high !== null) return `${low} – ${high}`;
  if (high !== null) return `< ${high}`;
  if (low !== null) return `> ${low}`;
  return '';
}

/** A typed number: "", "-" or text → null; "6,9" is read as 6.9 (Indian keyboards on some machines). */
export function parseValue(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!t || !/^-?\d*\.?\d+$/.test(t)) return null;
  return Number(t);
}

/** The item's result, or null (the generated type says it is always there; the API sends null until entered). */
export const resultOf = (item: Pick<LabOrderItem, 'result'>): LabResult | null =>
  (item.result as LabResult | null | undefined) ?? null;

/** Tests still in the lab's hands (not authorised, rejected or cancelled). */
export const isOpen = (s: ItemStatus) => !['AUTHORISED', 'REJECTED', 'CANCELLED'].includes(s);

/** The tubes still to collect (labelled, or not collected earlier and to try again). */
export const toCollect = (order: Pick<LabOrder, 'samples'>) =>
  byDrawOrder(order.samples.filter((s) => s.status === 'LABELLED' || s.status === 'NOT_COLLECTED'));

/** Tests without a tube yet (labels not made). */
export const unlabelled = (order: Pick<LabOrder, 'items'>) =>
  order.items.filter((i) => i.status === 'ORDERED' && !i.sampleId);

/** Order progress for a list row: "3 / 5 reported". */
export const progress = (order: Pick<LabOrder, 'items'>) => {
  const live = order.items.filter((i) => i.status !== 'CANCELLED' && i.status !== 'REJECTED');
  return { done: live.filter((i) => i.status === 'AUTHORISED').length, total: live.length };
};

/** The control runs of a Levey-Jennings chart with their position in SD from the target. */
export function ljPoints(runs: readonly LabQcRun[]) {
  return runs.map((r, i) => ({
    n: i + 1,
    at: r.runAt,
    z: r.z,
    value: r.value,
    outcome: r.outcome,
    reject: r.outcome.startsWith('REJECT'),
    warn: r.outcome === 'WARN_1_2S',
  }));
}
/** Horizontal lines of a Levey-Jennings chart: the mean and ±1, 2, 3 SD as values. */
export const ljLines = (mean: number, sd: number) =>
  [-3, -2, -1, 0, 1, 2, 3].map((k) => ({ k, value: Math.round((mean + k * sd) * 10_000) / 10_000 }));

/** Minutes since an ISO time (critical calls, waiting time). */
export const minutesSince = (iso: string, now = Date.now()) =>
  Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));

/** The message for an API error: lab.errors.<CODE> when translated, else the server's detail. */
export function labErrorText(t: TFunction, error: unknown): string {
  if (isNetworkError(error)) return t('errors.network');
  const problem = problemOf(error);
  if (!problem) return t('errors.generic');
  const key = `lab.errors.${problem.code}`;
  if (!i18n.exists(key)) return problem.detail;
  // the server names the tests (codes) in the detail: keep them after the translated sentence
  const named = /:\s*(.+?)\.?$/.exec(problem.detail)?.[1];
  return named && problem.detail.includes(':') ? `${t(key)} (${named})` : t(key);
}
export const errorCode = (error: unknown) => problemOf(error)?.code;

/** Reload what the lab screens (and the billing counter, for lab charges) show after a change. */
export const invalidateLab = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (q) =>
      typeof q.queryKey[0] === 'string' &&
      (q.queryKey[0].startsWith('/lab') || q.queryKey[0].startsWith('/billing/charges')),
  });

/** Does a row match what was typed (patient name, UHID, order no., sample no.)? Case does not matter. */
export function matches(values: readonly (string | null | undefined)[], text: string): boolean {
  const q = text.trim().toLowerCase();
  if (!q) return true;
  return values.some((v) => v?.toLowerCase().includes(q));
}

/** Sample nos. typed or pasted one per line / comma separated, upper case, no repeats. */
export const parseSampleNos = (text: string) => [
  ...new Set(
    text
      .split(/[\s,;]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
  ),
];

/** What the technologist has typed in one row of the entry grid (all text, read on save). */
export type Draft = { value: string; qualifier: '' | '<' | '>'; comment: string; dilution: string };

/**
 * The API entry for a grid row, or null when nothing usable was typed. A numeric test needs a number ("<0.5" can be
 * typed as qualifier "<" + 0.5); an option or text test sends the text. A dilution is a whole factor of 2 or more.
 */
export function entryOf(
  row: Pick<LabWorklistRow, 'item'>,
  draft: Draft | undefined,
): EnterLabResultsBodyEntriesItem | null {
  if (!draft || !draft.value.trim()) return null;
  const { test } = row.item;
  const comment = draft.comment.trim() || null;
  if (test.resultType === 'NUMERIC') {
    let text = draft.value.trim();
    let qualifier = draft.qualifier || null;
    if (!qualifier && (text.startsWith('<') || text.startsWith('>'))) {
      qualifier = text[0] as '<' | '>';
      text = text.slice(1);
    }
    const value = parseValue(text);
    if (value === null) return null;
    const dilution = parseValue(draft.dilution);
    return {
      itemId: row.item.id,
      value,
      qualifier,
      comment,
      ...(dilution !== null && dilution >= 2 && Number.isInteger(dilution) ? { dilution } : {}),
    };
  }
  return { itemId: row.item.id, text: draft.value.trim(), comment };
}

export type SampleGroup = {
  key: string;
  sampleNo: string | null;
  orderNo: string;
  priority: Priority;
  patient: LabWorklistRow['patient'];
  rows: LabWorklistRow[];
};

/** Worklist rows grouped by tube (the order is kept: the first row of a tube places the whole tube). */
export function groupBySample(rows: readonly LabWorklistRow[]): SampleGroup[] {
  const groups = new Map<string, SampleGroup>();
  for (const r of rows) {
    const key = r.sampleNo ?? r.orderId;
    const g = groups.get(key);
    if (g) g.rows.push(r);
    else
      groups.set(key, {
        key,
        sampleNo: r.sampleNo,
        orderNo: r.orderNo,
        priority: r.priority,
        patient: r.patient,
        rows: [r],
      });
  }
  return [...groups.values()];
}

/** The results of a row the pathologist can sign now, and the critical ones still waiting for their call. */
export function signable(row: LabAuthoriseRow) {
  const results = row.items.map((i) => ({ item: i, result: resultOf(i) })).filter((x) => x.result !== null);
  return {
    ready: results.filter((x) => !x.result!.critical || x.result!.criticalCalled).map((x) => x.result!.id),
    needCall: results.filter((x) => x.result!.critical && !x.result!.criticalCalled),
  };
}

/** "CHEM1 · Glucose · L2 · LOT42": a QC material in a picker. */
export const materialLabel = (m: Pick<LabQcMaterial, 'analyzer' | 'test' | 'level' | 'lot'>) =>
  `${m.analyzer.code} · ${m.test.name} · L${m.level} · ${m.lot}`;
