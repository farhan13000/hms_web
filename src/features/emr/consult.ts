// Helpers for the consultation screen: the form's shape, prescription lines, frequency check, the tab-local draft
// and API error text. No React here, so they are easy to test.
import type { TFunction } from 'i18next';
import { z } from 'zod';
import type {
  EmrConsultNote,
  EmrRxItem,
  EmrRxItemInput,
  EmrRxItemInputRoute,
  EmrRxItemInputTiming,
  EmrSaveNote,
} from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import i18n from '@/i18n';

export const TIMINGS = [
  'AFTER_FOOD',
  'BEFORE_FOOD',
  'WITH_FOOD',
  'EMPTY_STOMACH',
  'BEDTIME',
  'ANY_TIME',
] as const satisfies readonly EmrRxItemInputTiming[];
export const ROUTES = [
  'ORAL',
  'SUBLINGUAL',
  'TOPICAL',
  'INHALED',
  'NASAL',
  'EYE',
  'EAR',
  'RECTAL',
  'VAGINAL',
  'IV',
  'IM',
  'SC',
  'OTHER',
] as const satisfies readonly EmrRxItemInputRoute[];

/** The frequencies a doctor writes most; anything else can be typed. */
export const FREQUENCY_CHIPS = ['1-0-1', '1-1-1', '1-0-0', '0-0-1', '½-0-½', 'SOS'] as const;
/** Common complaints, one tap each (they are added to the complaints text). */
export const COMPLAINT_CHIPS = [
  'fever',
  'cough',
  'cold',
  'headache',
  'bodyAche',
  'stomachPain',
  'vomiting',
  'loosemotions',
] as const;
/** Hindi words for the patient's instructions line. */
export const HINDI_QUICK_WORDS = ['खाने के बाद', 'खाने से पहले', 'सोते समय', 'ज़रूरत पर', 'पानी के साथ'] as const;
/** Hindi advice phrases (added to the advice text as new lines). */
export const ADVICE_PHRASES = [
  'खूब पानी पिएं',
  'आराम करें',
  'तला-भुना खाना न खाएं',
  'दवा पूरी खाएं',
  'तबीयत बिगड़े तो तुरंत आएं',
] as const;
export const FOLLOW_UP_DAYS = [3, 7, 15, 30] as const;

const ABBREVIATIONS = new Set([
  'OD',
  'QD',
  'BD',
  'BID',
  'TDS',
  'TID',
  'QID',
  'QDS',
  'HS',
  'SOS',
  'PRN',
  'STAT',
]);
const SLOT = /^(\d{1,2}(\.\d{1,2})?|\d?(½|1\/2))$/;

/**
 * Can the API read this frequency? "1-0-1", "½-0-½", "1-1-1-1", OD / BD / TDS / QID / HS, SOS, STAT. Only a screen
 * check (the API decides); it keeps a half-typed "1-0-" out of the autosave.
 */
export function isFrequency(input: string): boolean {
  const raw = input.trim().toUpperCase().replace(/\s+/g, '');
  if (ABBREVIATIONS.has(raw)) return true;
  const parts = raw.split('-');
  if (parts.length < 3 || parts.length > 4 || !parts.every((p) => SLOT.test(p))) return false;
  return parts.some((p) => !/^0+(\.0+)?$/.test(p));
}

export const ICD10 = /^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/;

/** One prescription line as the form holds it (numbers as text, so a field can be empty while typing). */
export type RxLine = {
  stockItemId: string | null;
  /** What the screen shows: the brand name for a stock drug, the generic name otherwise */
  drugName: string;
  genericName: string;
  schedule: string | null;
  dose: string;
  frequency: string;
  timing: EmrRxItemInputTiming;
  durationDays: string;
  route: EmrRxItemInputRoute;
  instructionsEn: string;
  instructionsHi: string;
};

export const newLine = (o: Partial<RxLine> = {}): RxLine => ({
  stockItemId: null,
  drugName: '',
  genericName: '',
  schedule: null,
  dose: '',
  frequency: '',
  timing: 'AFTER_FOOD',
  durationDays: '',
  route: 'ORAL',
  instructionsEn: '',
  instructionsHi: '',
  ...o,
});

const days = (text: string): number | null => {
  const n = Number(text.trim());
  return text.trim() && Number.isInteger(n) && n >= 1 && n <= 365 ? n : null;
};

/** A line the API will accept: a drug, a dose, a readable frequency and (if typed) 1–365 days. */
export const isComplete = (l: RxLine): boolean =>
  (!!l.stockItemId || !!l.genericName.trim()) &&
  !!l.dose.trim() &&
  isFrequency(l.frequency) &&
  (!l.durationDays.trim() || days(l.durationDays) !== null);

export const toInput = (l: RxLine): EmrRxItemInput => ({
  stockItemId: l.stockItemId,
  genericName: l.stockItemId ? l.genericName.trim() || null : l.genericName.trim(),
  dose: l.dose.trim(),
  frequency: l.frequency.trim(),
  timing: l.timing,
  durationDays: days(l.durationDays),
  route: l.route,
  instructionsEn: l.instructionsEn.trim(),
  instructionsHi: l.instructionsHi.trim(),
});

/** A saved line (or a line of a past prescription) back into the form. */
export const fromItem = (i: EmrRxItem): RxLine =>
  newLine({
    stockItemId: i.stockItemId,
    drugName: i.drugName,
    genericName: i.genericName ?? '',
    schedule: i.schedule,
    dose: i.dose,
    frequency: i.frequency,
    timing: i.timing,
    durationDays: i.durationDays === null ? '' : String(i.durationDays),
    route: i.route,
    instructionsEn: i.instructionsEn,
    instructionsHi: i.instructionsHi,
  });

/** A favourite (RX_SET template) line: the name comes back from the API when the prescription is saved. */
export const fromInput = (i: EmrRxItemInput): RxLine =>
  newLine({
    stockItemId: i.stockItemId ?? null,
    drugName: i.genericName ?? '',
    genericName: i.genericName ?? '',
    dose: i.dose,
    frequency: i.frequency,
    timing: i.timing ?? 'AFTER_FOOD',
    durationDays: i.durationDays ? String(i.durationDays) : '',
    route: i.route ?? 'ORAL',
    instructionsEn: i.instructionsEn ?? '',
    instructionsHi: i.instructionsHi ?? '',
  });

// ---- the form ----------------------------------------------------------------------------------------------------

const Line = z
  .object({
    stockItemId: z.string().nullable(),
    drugName: z.string(),
    genericName: z.string(),
    schedule: z.string().nullable(),
    dose: z.string().trim().min(1, 'emr.errors.dose').max(50),
    frequency: z.string().refine(isFrequency, 'emr.errors.frequency'),
    timing: z.enum(TIMINGS),
    durationDays: z.string().refine((v) => !v.trim() || days(v) !== null, 'emr.errors.days'),
    route: z.enum(ROUTES),
    instructionsEn: z.string().max(300),
    instructionsHi: z.string().max(300),
  })
  .refine((l) => !!l.stockItemId || !!l.genericName.trim(), {
    path: ['drugName'],
    message: 'emr.errors.drug',
  });

/** Full check before signing; the autosave sends what is there without it. */
export const consultSchema = z.object({
  complaints: z.string().trim().min(1, 'emr.errors.complaints').max(5000),
  history: z.string().max(5000),
  examination: z.string().max(5000),
  diagnosis: z.string().trim().min(1, 'emr.errors.diagnosis').max(1000),
  icd10Code: z
    .string()
    .trim()
    .refine((v) => !v || ICD10.test(v.toUpperCase()), 'emr.errors.icd'),
  advice: z.string().max(5000),
  followUpDate: z.string(),
  items: z.array(Line).max(30),
});
export type ConsultValues = z.infer<typeof consultSchema>;

export const emptyConsult = (): ConsultValues => ({
  complaints: '',
  history: '',
  examination: '',
  diagnosis: '',
  icd10Code: '',
  advice: '',
  followUpDate: '',
  items: [],
});

export const fromNote = (n: EmrConsultNote | null, items: EmrRxItem[]): ConsultValues => ({
  complaints: n?.complaints ?? '',
  history: n?.history ?? '',
  examination: n?.examination ?? '',
  diagnosis: n?.diagnosis ?? '',
  icd10Code: n?.icd10Code ?? '',
  advice: n?.advice ?? '',
  followUpDate: n?.followUpDate ?? '',
  items: items.map(fromItem),
});

/** The note as the autosave sends it: an ICD code that is not valid yet goes as null, not as an error. */
export function noteBody(v: ConsultValues): EmrSaveNote {
  const icd = v.icd10Code.trim().toUpperCase();
  return {
    complaints: v.complaints.trim(),
    history: v.history.trim(),
    examination: v.examination.trim(),
    diagnosis: v.diagnosis.trim(),
    icd10Code: ICD10.test(icd) ? icd : null,
    advice: v.advice.trim(),
    followUpDate: v.followUpDate || null,
  };
}

/** Adds a word or phrase to a text: once only, on a new line or after a space. */
export function addText(current: string, phrase: string, separator: ', ' | '\n' | ' '): string {
  const text = current.trim();
  if (!text) return phrase;
  if (text.toLowerCase().includes(phrase.toLowerCase())) return text;
  return `${text}${separator}${phrase}`;
}

// ---- the tab-local draft -----------------------------------------------------------------------------------------

const draftKey = (visitId: string) => `hms.emr.draft.${visitId}`;

/** A draft is half-typed by nature: only its shape is checked, not the rules for signing. */
const text = z.string().catch('');
const draftSchema = z.object({
  complaints: text,
  history: text,
  examination: text,
  diagnosis: text,
  icd10Code: text,
  advice: text,
  followUpDate: text,
  items: z
    .array(
      z.object({
        stockItemId: z.string().nullable().catch(null),
        drugName: text,
        genericName: text,
        schedule: z.string().nullable().catch(null),
        dose: text,
        frequency: text,
        timing: z.enum(TIMINGS).catch('AFTER_FOOD'),
        durationDays: text,
        route: z.enum(ROUTES).catch('ORAL'),
        instructionsEn: text,
        instructionsHi: text,
      }),
    )
    .max(30),
});

/**
 * What was typed since the last save, kept in sessionStorage (this tab only, gone when the tab closes), so a refresh
 * or a crash never loses a sentence. Cleared after each save.
 */
export function loadDraft(visitId: string): ConsultValues | null {
  try {
    const raw = sessionStorage.getItem(draftKey(visitId));
    if (!raw) return null;
    const parsed = draftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
export function saveDraft(visitId: string, values: ConsultValues): void {
  try {
    sessionStorage.setItem(draftKey(visitId), JSON.stringify(values));
  } catch {
    // storage full or blocked: the autosave still runs
  }
}
export const clearDraft = (visitId: string): void => sessionStorage.removeItem(draftKey(visitId));

// ---- paper size (a per-user printer choice, nothing private) ---------------------------------------------------

export type PaperSize = 'A5' | 'A4';
const paperKey = (userId: string) => `hms.emr.paper.${userId}`;
export const loadPaper = (userId: string): PaperSize =>
  localStorage.getItem(paperKey(userId)) === 'A4' ? 'A4' : 'A5';
export const savePaper = (userId: string, size: PaperSize): void =>
  localStorage.setItem(paperKey(userId), size);

// ---- errors ------------------------------------------------------------------------------------------------------

/** The message for a failed EMR call: our text for the codes we know (emr.errors.<CODE>), else the API's detail. */
export function emrError(t: TFunction, error: unknown): string {
  if (isNetworkError(error)) return t('errors.network');
  const problem = problemOf(error);
  if (!problem) return t('errors.generic');
  const key = `emr.errors.${problem.code}`;
  return i18n.exists(key) ? t(key) : problem.detail;
}

/**
 * The prescription line an API error points at: "body.items.2.dose" → { line: 2, field: "dose" }. `sent` maps the
 * sent line number back to the form's line (only complete lines are sent).
 */
export function lineErrors(
  error: unknown,
  sent: number[],
): { index: number; field: keyof RxLine; message: string }[] {
  const problem = problemOf(error);
  const out: { index: number; field: keyof RxLine; message: string }[] = [];
  for (const e of problem?.errors ?? []) {
    const m = /^body\.items\.(\d+)(?:\.(\w+))?/.exec(e.path);
    const index = m ? sent[Number(m[1])] : undefined;
    if (index === undefined) continue;
    const field = m?.[2] === 'stockItemId' || m?.[2] === 'genericName' || !m?.[2] ? 'drugName' : m[2];
    out.push({ index, field: field as keyof RxLine, message: e.message });
  }
  return out;
}
