import { z } from 'zod';
import type { CreatePatientRequest, Patient, UpdatePatientRequest } from '@/api/generated/model';

// The same rules as hms-api (src/modules/patient/rules.ts and schemas.ts), checked here first so the counter gets
// instant feedback. The API checks again; its errors are mapped onto the same fields. Messages are i18n keys.

export const MAX_AGE_YEARS = 120;
export const NAME_PATTERN = /^\p{L}[\p{L}\p{M} .']*$/u;
const TZ = 'Asia/Kolkata';

/** Today's date in India as YYYY-MM-DD (en-CA formats dates that way). */
export const todayIST = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

/** Whole years between a YYYY-MM-DD birth date and today in India. */
export function ageFromDob(dob: string, today: string = todayIST()): number {
  const [by, bm, bd] = dob.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** Only the age is known: the date of birth becomes 1 July of that year (spec TC-05), flagged as estimated. */
export const estimatedDob = (age: number, today: string = todayIST()): string =>
  `${Number(today.slice(0, 4)) - age}-07-01`;

/** A real calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** "+91 98765-43212", "098765 43212" → "9876543212"; null when it is not an Indian mobile. */
export function normaliseMobile(input: string): string | null {
  let d = input.replace(/[\s-]/g, '');
  if (d.startsWith('+91')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

/** What a search box text looks like, so "New registration" can pre-fill the right field. */
export function searchKind(q: string): 'mobile' | 'uhid' | 'abha' | 'name' {
  const text = q.trim();
  if (normaliseMobile(text)) return 'mobile';
  if (/^\d{14}$/.test(text.replace(/[\s-]/g, ''))) return 'abha';
  if (/\//.test(text) || /^[A-Z0-9]{1,10}\/?\d{4}-\d{2}/i.test(text)) return 'uhid';
  return 'name';
}

export const TITLES = ['MR', 'MRS', 'MS', 'MASTER', 'BABY', 'DR'] as const;
export const GENDERS = ['M', 'F', 'OTHER'] as const;
export const RELATIVE_TYPES = ['FATHER', 'HUSBAND', 'MOTHER', 'GUARDIAN'] as const;
export const CATEGORIES = ['GENERAL', 'SENIOR', 'STAFF', 'BPL', 'VIP', 'CORPORATE'] as const;
export const PAYERS = ['CASH', 'INSURANCE', 'SCHEME', 'CORPORATE'] as const;
export const BLOOD_GROUPS = [
  'A_POS',
  'A_NEG',
  'B_POS',
  'B_NEG',
  'AB_POS',
  'AB_NEG',
  'O_POS',
  'O_NEG',
] as const;
export const MARITAL_STATUSES = ['SINGLE', 'MARRIED', 'WIDOWED', 'DIVORCED', 'SEPARATED'] as const;
/** The fields a full registration needs (spec W2: Full = all sections). */
export const ADDRESS_FIELDS = ['addressLine', 'city', 'state', 'pincode'] as const;
export const GUARDIAN_FIELDS = ['guardianName', 'guardianRelation', 'guardianMobile'] as const;
/** Changing these needs patient.edit_sensitive and a reason (A05). */
export const SENSITIVE_FIELDS = ['firstName', 'middleName', 'lastName', 'gender', 'dateOfBirth'] as const;

/**
 * Every input is a string ('' = empty) so the form never fights with number / null conversions; toCreateBody and
 * toUpdateBody turn the values into the API body. `dobSource` says which of DOB / age the user typed last: the
 * other one is only a display of it.
 */
export const patientFormSchema = z
  .object({
    mode: z.enum(['QUICK', 'FULL']),
    title: z.string(),
    firstName: z.string(),
    middleName: z.string(),
    lastName: z.string(),
    gender: z.string(),
    dateOfBirth: z.string(),
    ageYears: z.string(),
    dobSource: z.enum(['dob', 'age']),
    relativeType: z.string(),
    relativeName: z.string(),
    mobile: z.string(),
    altMobile: z.string(),
    email: z.string(),
    addressLine: z.string(),
    city: z.string(),
    district: z.string(),
    state: z.string(),
    pincode: z.string(),
    guardianName: z.string(),
    guardianRelation: z.string(),
    guardianMobile: z.string(),
    emergencyContactName: z.string(),
    emergencyContactRelation: z.string(),
    emergencyContactMobile: z.string(),
    category: z.string(),
    defaultPayer: z.string(),
    bloodGroup: z.string(),
    maritalStatus: z.string(),
    isMlc: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const fail = (path: keyof typeof v, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    const name = (
      path:
        'firstName' | 'middleName' | 'lastName' | 'relativeName' | 'guardianName' | 'emergencyContactName',
      required: boolean,
    ) => {
      const value = v[path].trim();
      if (!value) {
        if (required) fail(path, 'patients.errors.required');
      } else if (value.length > 50 || !NAME_PATTERN.test(value)) fail(path, 'patients.errors.name');
    };
    const mobile = (
      path: 'mobile' | 'altMobile' | 'guardianMobile' | 'emergencyContactMobile',
      required: boolean,
    ) => {
      const value = v[path].trim();
      if (!value) {
        if (required) fail(path, 'patients.errors.required');
      } else if (!normaliseMobile(value)) fail(path, 'patients.errors.mobile');
    };

    name('firstName', true);
    name('middleName', false);
    name('lastName', false);
    name('relativeName', false);
    name('emergencyContactName', false);
    if (!(GENDERS as readonly string[]).includes(v.gender)) fail('gender', 'patients.errors.gender');
    mobile('mobile', true);
    mobile('altMobile', false);
    mobile('emergencyContactMobile', false);
    if (v.email.trim() && !z.email().safeParse(v.email.trim()).success)
      fail('email', 'patients.errors.email');
    if (v.pincode.trim() && !/^\d{6}$/.test(v.pincode.trim())) fail('pincode', 'patients.errors.pincode');

    const age = ageOf(v);
    if (v.dobSource === 'dob') {
      if (!v.dateOfBirth) fail('dateOfBirth', 'patients.errors.dobOrAge');
      else if (!isIsoDate(v.dateOfBirth)) fail('dateOfBirth', 'patients.errors.dob');
      else if (v.dateOfBirth > todayIST()) fail('dateOfBirth', 'patients.errors.dobFuture');
      else if (age !== null && age > MAX_AGE_YEARS) fail('dateOfBirth', 'patients.errors.ageMax');
    } else if (!/^\d{1,3}$/.test(v.ageYears.trim())) fail('ageYears', 'patients.errors.dobOrAge');
    else if (Number(v.ageYears) > MAX_AGE_YEARS) fail('ageYears', 'patients.errors.ageMax');

    // Spec BR-06: under 18 the guardian's name, relation and mobile are required.
    const minor = age !== null && age < 18;
    name('guardianName', minor);
    mobile('guardianMobile', minor);
    if (minor && !v.guardianRelation.trim()) fail('guardianRelation', 'patients.errors.required');

    if (v.mode === 'FULL') {
      for (const f of ADDRESS_FIELDS) if (!v[f].trim()) fail(f, 'patients.errors.requiredFull');
    }
  });

export type PatientFormValues = z.infer<typeof patientFormSchema>;

/** The age the form currently means (from the DOB or the age box), or null while neither is valid. */
export function ageOf(v: Pick<PatientFormValues, 'dobSource' | 'dateOfBirth' | 'ageYears'>): number | null {
  // a date in the future has no age (it is an error of its own, not a child needing a guardian)
  if (v.dobSource === 'dob')
    return isIsoDate(v.dateOfBirth) && v.dateOfBirth <= todayIST() ? ageFromDob(v.dateOfBirth) : null;
  return /^\d{1,3}$/.test(v.ageYears.trim()) ? Number(v.ageYears) : null;
}

export const emptyPatientForm = (prefill: Partial<PatientFormValues> = {}): PatientFormValues => ({
  mode: 'QUICK',
  title: '',
  firstName: '',
  middleName: '',
  lastName: '',
  gender: '',
  dateOfBirth: '',
  ageYears: '',
  dobSource: 'dob',
  relativeType: 'FATHER',
  relativeName: '',
  mobile: '',
  altMobile: '',
  email: '',
  addressLine: '',
  city: '',
  district: '',
  state: '',
  pincode: '',
  guardianName: '',
  guardianRelation: '',
  guardianMobile: '',
  emergencyContactName: '',
  emergencyContactRelation: '',
  emergencyContactMobile: '',
  category: 'GENERAL',
  defaultPayer: 'CASH',
  bloodGroup: '',
  maritalStatus: '',
  isMlc: false,
  ...prefill,
});

/** The search text a user typed becomes the matching first field of a new registration. */
export function prefillFromSearch(q: string | null): Partial<PatientFormValues> {
  const text = (q ?? '').trim();
  if (!text) return {};
  const kind = searchKind(text);
  if (kind === 'mobile') return { mobile: normaliseMobile(text) ?? text };
  if (kind !== 'name') return {};
  const [first = '', ...rest] = text.split(/\s+/);
  return { firstName: first, lastName: rest.join(' ') };
}

/** An existing patient as form values (the profile's Details tab). */
export const patientToForm = (p: Patient): PatientFormValues =>
  emptyPatientForm({
    mode: 'QUICK',
    title: p.title ?? '',
    firstName: p.firstName,
    middleName: p.middleName ?? '',
    lastName: p.lastName ?? '',
    gender: p.gender,
    dateOfBirth: p.dateOfBirth,
    ageYears: String(p.ageYears),
    dobSource: p.dobEstimated ? 'age' : 'dob',
    relativeType: p.relativeType ?? 'FATHER',
    relativeName: p.relativeName ?? '',
    mobile: p.mobile,
    altMobile: p.altMobile ?? '',
    email: p.email ?? '',
    addressLine: p.addressLine ?? '',
    city: p.city ?? '',
    district: p.district ?? '',
    state: p.state ?? '',
    pincode: p.pincode ?? '',
    guardianName: p.guardianName ?? '',
    guardianRelation: p.guardianRelation ?? '',
    guardianMobile: p.guardianMobile ?? '',
    emergencyContactName: p.emergencyContactName ?? '',
    emergencyContactRelation: p.emergencyContactRelation ?? '',
    emergencyContactMobile: p.emergencyContactMobile ?? '',
    category: p.category,
    defaultPayer: p.defaultPayer,
    bloodGroup: p.bloodGroup ?? '',
    maritalStatus: p.maritalStatus ?? '',
    isMlc: p.isMlc,
  });

const text = (s: string) => s.trim() || null;
const mobileOrNull = (s: string) => (s.trim() ? (normaliseMobile(s) ?? s.trim()) : null);
const pick = <T extends string>(s: string) => (s ? (s as T) : null);

/** The parts a registration and an edit share, in API form ('' → null). */
function detailBody(v: PatientFormValues) {
  return {
    title: pick<NonNullable<CreatePatientRequest['title']>>(v.title),
    middleName: text(v.middleName),
    lastName: text(v.lastName),
    relativeType: text(v.relativeName)
      ? pick<NonNullable<CreatePatientRequest['relativeType']>>(v.relativeType)
      : null,
    relativeName: text(v.relativeName),
    altMobile: mobileOrNull(v.altMobile),
    email: text(v.email),
    addressLine: text(v.addressLine),
    city: text(v.city),
    district: text(v.district),
    state: text(v.state),
    pincode: text(v.pincode),
    guardianName: text(v.guardianName),
    guardianRelation: text(v.guardianRelation),
    guardianMobile: mobileOrNull(v.guardianMobile),
    emergencyContactName: text(v.emergencyContactName),
    emergencyContactRelation: text(v.emergencyContactRelation),
    emergencyContactMobile: mobileOrNull(v.emergencyContactMobile),
    bloodGroup: pick<NonNullable<CreatePatientRequest['bloodGroup']>>(v.bloodGroup),
    maritalStatus: pick<NonNullable<CreatePatientRequest['maritalStatus']>>(v.maritalStatus),
    isMlc: v.isMlc,
  };
}

/** Exactly one of dateOfBirth / ageYears, whichever the user typed. */
const dobBody = (v: PatientFormValues) =>
  v.dobSource === 'dob' ? { dateOfBirth: v.dateOfBirth } : { ageYears: Number(v.ageYears) };

export function toCreateBody(v: PatientFormValues): CreatePatientRequest {
  return {
    mode: v.mode,
    firstName: v.firstName.trim(),
    gender: v.gender as CreatePatientRequest['gender'],
    ...dobBody(v),
    mobile: normaliseMobile(v.mobile) ?? v.mobile.trim(),
    category: v.category as CreatePatientRequest['category'],
    defaultPayer: v.defaultPayer as CreatePatientRequest['defaultPayer'],
    ...detailBody(v),
  };
}

/**
 * Only what changed since `before` (the patient as loaded), so an unchanged sensitive field never needs a reason.
 * Returns the body and which sensitive fields it touches.
 */
export function toUpdateBody(
  before: PatientFormValues,
  v: PatientFormValues,
  version: number,
): { body: UpdatePatientRequest; sensitive: string[] } {
  const all: Record<string, unknown> = {
    firstName: v.firstName.trim(),
    gender: v.gender,
    mobile: normaliseMobile(v.mobile) ?? v.mobile.trim(),
    category: v.category,
    defaultPayer: v.defaultPayer,
    ...detailBody(v),
  };
  const old: Record<string, unknown> = {
    firstName: before.firstName.trim(),
    gender: before.gender,
    mobile: before.mobile,
    category: before.category,
    defaultPayer: before.defaultPayer,
    ...detailBody(before),
  };
  const body: Record<string, unknown> = { version };
  for (const [key, value] of Object.entries(all)) if (value !== old[key]) body[key] = value;

  // DOB: changed when the user typed a different date, or a new age (which the API turns into 1 July).
  const dobChanged =
    v.dobSource === 'dob'
      ? v.dateOfBirth !== before.dateOfBirth || before.dobSource === 'age'
      : v.ageYears.trim() !== before.ageYears.trim() || before.dobSource === 'dob';
  if (dobChanged) Object.assign(body, dobBody(v));

  // Replacing an estimated DOB with the real one is a normal edit (spec edge case), not a sensitive change.
  const realDobForEstimate = before.dobSource === 'age' && v.dobSource === 'dob';
  const sensitive = SENSITIVE_FIELDS.filter((f) =>
    f === 'dateOfBirth' ? dobChanged && !realDobForEstimate : f in body,
  );
  return { body: body as unknown as UpdatePatientRequest, sensitive };
}
