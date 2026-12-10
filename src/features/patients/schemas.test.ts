import { describe, expect, it } from 'vitest';
import {
  ageFromDob,
  emptyPatientForm,
  estimatedDob,
  isIsoDate,
  normaliseMobile,
  patientFormSchema,
  prefillFromSearch,
  searchKind,
  todayIST,
  toCreateBody,
  toUpdateBody,
  type PatientFormValues,
} from './schemas';

const valid = (o: Partial<PatientFormValues> = {}) =>
  emptyPatientForm({
    firstName: 'Ramesh',
    gender: 'M',
    dateOfBirth: '1980-05-14',
    mobile: '9876543212',
    ...o,
  });
const errorsOf = (v: PatientFormValues) => {
  const r = patientFormSchema.safeParse(v);
  return r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message]));
};

describe('patient form rules', () => {
  it('age from DOB and the 1 July estimate use the Indian date', () => {
    expect(ageFromDob('1974-07-02', '2026-07-01')).toBe(51);
    expect(ageFromDob('1974-07-01', '2026-07-01')).toBe(52);
    expect(estimatedDob(52, '2026-12-10')).toBe('1974-07-01');
    // 20:00 UTC on 31 Dec is already 1 Jan in India
    expect(todayIST(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
    expect(isIsoDate('2026-02-30')).toBe(false);
  });

  it('mobile accepts +91, spaces and a leading 0; search text is classified', () => {
    expect(normaliseMobile('+91 98765-43212')).toBe('9876543212');
    expect(normaliseMobile('098765 43212')).toBe('9876543212');
    expect(normaliseMobile('5876543212')).toBeNull();
    expect(searchKind('9876543212')).toBe('mobile');
    expect(searchKind('UHID/2026-27/000123-6')).toBe('uhid');
    expect(searchKind('12345678901234')).toBe('abha');
    expect(searchKind('ramesh kumar')).toBe('name');
    expect(prefillFromSearch('ramesh kumar')).toEqual({ firstName: 'ramesh', lastName: 'kumar' });
    expect(prefillFromSearch('+91 9876543212')).toEqual({ mobile: '9876543212' });
    expect(prefillFromSearch('UHID/2026-27/000123')).toEqual({});
  });

  it('needs name, gender, DOB or age and a valid mobile', () => {
    expect(errorsOf(valid())).toEqual({});
    expect(errorsOf(emptyPatientForm())).toEqual({
      firstName: 'patients.errors.required',
      gender: 'patients.errors.gender',
      mobile: 'patients.errors.required',
      dateOfBirth: 'patients.errors.dobOrAge',
    });
    expect(errorsOf(valid({ firstName: 'R2D2', mobile: '12345' }))).toEqual({
      firstName: 'patients.errors.name',
      mobile: 'patients.errors.mobile',
    });
    expect(errorsOf(valid({ firstName: 'रमेश' }))).toEqual({});
    expect(errorsOf(valid({ dobSource: 'age', ageYears: '121' }))).toEqual({
      ageYears: 'patients.errors.ageMax',
    });
    expect(errorsOf(valid({ dateOfBirth: '2999-01-01' }))).toEqual({
      dateOfBirth: 'patients.errors.dobFuture',
    });
  });

  it('a child needs a guardian (spec BR-06); a full registration needs the address', () => {
    expect(errorsOf(valid({ dobSource: 'age', ageYears: '15' }))).toEqual({
      guardianName: 'patients.errors.required',
      guardianMobile: 'patients.errors.required',
      guardianRelation: 'patients.errors.required',
    });
    expect(errorsOf(valid({ mode: 'FULL', pincode: '4110' }))).toEqual({
      pincode: 'patients.errors.pincode',
      addressLine: 'patients.errors.requiredFull',
      city: 'patients.errors.requiredFull',
      state: 'patients.errors.requiredFull',
    });
  });

  it('the create body sends exactly one of DOB / age, cleaned mobiles and null for empty fields', () => {
    const body = toCreateBody(
      valid({ dobSource: 'age', ageYears: '52', mobile: '+91 98765 43212', lastName: ' ' }),
    );
    expect(body).toMatchObject({ firstName: 'Ramesh', ageYears: 52, mobile: '9876543212', lastName: null });
    expect(body).not.toHaveProperty('dateOfBirth');
    expect(toCreateBody(valid())).toMatchObject({ dateOfBirth: '1980-05-14' });
    expect(toCreateBody(valid())).not.toHaveProperty('ageYears');
  });

  it('the update body has only what changed and names the sensitive fields', () => {
    const before = valid({ city: 'Pune' });
    expect(toUpdateBody(before, before, 3)).toEqual({ body: { version: 3 }, sensitive: [] });
    expect(toUpdateBody(before, { ...before, city: 'Mumbai', mobile: '9876500000' }, 3)).toEqual({
      body: { version: 3, city: 'Mumbai', mobile: '9876500000' },
      sensitive: [],
    });
    expect(toUpdateBody(before, { ...before, firstName: 'Rakesh', dateOfBirth: '1981-05-14' }, 3)).toEqual({
      body: { version: 3, firstName: 'Rakesh', dateOfBirth: '1981-05-14' },
      sensitive: ['firstName', 'dateOfBirth'],
    });
  });

  it('replacing an estimated DOB with the real one is not a sensitive change', () => {
    const before = valid({ dobSource: 'age', ageYears: '52', dateOfBirth: '1974-07-01' });
    const after = { ...before, dobSource: 'dob' as const, dateOfBirth: '1974-03-14' };
    expect(toUpdateBody(before, after, 1)).toEqual({
      body: { version: 1, dateOfBirth: '1974-03-14' },
      sensitive: [],
    });
  });
});
