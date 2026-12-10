import { Lock } from 'lucide-react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormSection, NativeSelect, PatientField } from './fields';
import {
  ageFromDob,
  ageOf,
  BLOOD_GROUPS,
  CATEGORIES,
  estimatedDob,
  GENDERS,
  isIsoDate,
  MARITAL_STATUSES,
  PAYERS,
  RELATIVE_TYPES,
  TITLES,
  todayIST,
  type PatientFormValues,
} from './schemas';

/**
 * The patient fields, shared by registration and the profile's Details tab.
 * - `showAll` false (quick registration): identity, mobile, category and payer only (spec BR-03); the guardian
 *   section still appears for a child.
 * - `locked`: fields shown read-only with a lock (sensitive fields for users without patient.edit_sensitive).
 */
export function PatientFormFields({
  form,
  showAll,
  locked = [],
  autoFocus = false,
}: {
  form: UseFormReturn<PatientFormValues>;
  showAll: boolean;
  locked?: readonly string[];
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const { register, formState, watch, setValue } = form;
  const errors = formState.errors;
  const values = watch();
  const age = ageOf(values);
  const minor = age !== null && age < 18;
  const isLocked = (f: string) => locked.includes(f);
  const lockHint = (f: string) =>
    isLocked(f) ? (
      <span className="inline-flex items-center gap-1">
        <Lock className="size-3" aria-hidden />
        {t('patients.form.lockedHint')}
      </span>
    ) : undefined;

  const options = (list: readonly string[], group: string): [string, string][] =>
    list.map((v) => [v, t(`patients.${group}.${v}`)]);

  // Age and DOB fill each other; whichever the user typed last is what gets saved (dobSource).
  const dob = register('dateOfBirth', {
    onChange: (e: { target: { value: string } }) => {
      setValue('dobSource', 'dob');
      const value = e.target.value;
      setValue('ageYears', isIsoDate(value) && value <= todayIST() ? String(ageFromDob(value)) : '');
    },
  });
  const ageField = register('ageYears', {
    onChange: (e: { target: { value: string } }) => {
      setValue('dobSource', 'age');
      const value = e.target.value.trim();
      setValue('dateOfBirth', /^\d{1,3}$/.test(value) ? estimatedDob(Number(value)) : '');
    },
  });

  return (
    <div className="space-y-4">
      <FormSection title={t('patients.form.identity')}>
        <div className="grid gap-4 sm:grid-cols-[8rem_1fr_1fr_1fr]">
          <PatientField id="p-title" label={t('patients.fields.title')}>
            <NativeSelect
              id="p-title"
              options={options(TITLES, 'title')}
              emptyLabel="—"
              {...register('title')}
            />
          </PatientField>
          <PatientField
            id="p-firstName"
            label={t('patients.fields.firstName')}
            error={errors.firstName}
            hint={lockHint('firstName')}
          >
            <Input
              id="p-firstName"
              className="h-11"
              autoFocus={autoFocus}
              autoComplete="off"
              readOnly={isLocked('firstName')}
              aria-invalid={!!errors.firstName}
              aria-required
              {...register('firstName')}
            />
          </PatientField>
          <PatientField id="p-middleName" label={t('patients.fields.middleName')} error={errors.middleName}>
            <Input
              id="p-middleName"
              className="h-11"
              autoComplete="off"
              readOnly={isLocked('middleName')}
              aria-invalid={!!errors.middleName}
              {...register('middleName')}
            />
          </PatientField>
          <PatientField id="p-lastName" label={t('patients.fields.lastName')} error={errors.lastName}>
            <Input
              id="p-lastName"
              className="h-11"
              autoComplete="off"
              readOnly={isLocked('lastName')}
              aria-invalid={!!errors.lastName}
              {...register('lastName')}
            />
          </PatientField>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <PatientField
            id="p-gender"
            label={t('patients.fields.gender')}
            error={errors.gender}
            hint={lockHint('gender')}
          >
            {isLocked('gender') ? (
              // a locked choice is shown as text: a disabled <select> would drop its value from the form
              <Input
                id="p-gender"
                className="h-11"
                readOnly
                value={values.gender ? t(`patients.gender.${values.gender}`) : ''}
              />
            ) : (
              <NativeSelect
                id="p-gender"
                options={options(GENDERS, 'gender')}
                emptyLabel={t('patients.form.choose')}
                aria-invalid={!!errors.gender}
                aria-required
                {...register('gender')}
              />
            )}
          </PatientField>
          <PatientField
            id="p-dob"
            label={t('patients.fields.dateOfBirth')}
            error={errors.dateOfBirth}
            hint={
              lockHint('dateOfBirth') ??
              (values.dobSource === 'age' && values.dateOfBirth
                ? t('patients.form.estimatedHint')
                : undefined)
            }
          >
            <Input
              id="p-dob"
              type="date"
              className="h-11"
              max={todayIST()}
              readOnly={isLocked('dateOfBirth')}
              aria-invalid={!!errors.dateOfBirth}
              {...dob}
            />
          </PatientField>
          <PatientField id="p-age" label={t('patients.fields.ageYears')} error={errors.ageYears}>
            <Input
              id="p-age"
              inputMode="numeric"
              className="h-11"
              autoComplete="off"
              readOnly={isLocked('dateOfBirth')}
              aria-invalid={!!errors.ageYears}
              {...ageField}
            />
          </PatientField>
        </div>
        <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
          <PatientField id="p-relativeType" label={t('patients.fields.relativeType')}>
            <NativeSelect
              id="p-relativeType"
              options={options(RELATIVE_TYPES, 'relative')}
              {...register('relativeType')}
            />
          </PatientField>
          <PatientField
            id="p-relativeName"
            label={t('patients.fields.relativeName')}
            error={errors.relativeName}
          >
            <Input
              id="p-relativeName"
              className="h-11"
              autoComplete="off"
              aria-invalid={!!errors.relativeName}
              {...register('relativeName')}
            />
          </PatientField>
        </div>
      </FormSection>

      <FormSection title={t('patients.form.contact')}>
        <div className="grid gap-4 sm:grid-cols-3">
          <PatientField id="p-mobile" label={t('patients.fields.mobile')} error={errors.mobile}>
            <Input
              id="p-mobile"
              type="tel"
              inputMode="tel"
              className="h-11"
              autoComplete="off"
              aria-invalid={!!errors.mobile}
              aria-required
              {...register('mobile')}
            />
          </PatientField>
          {showAll && (
            <>
              <PatientField id="p-altMobile" label={t('patients.fields.altMobile')} error={errors.altMobile}>
                <Input
                  id="p-altMobile"
                  type="tel"
                  className="h-11"
                  aria-invalid={!!errors.altMobile}
                  {...register('altMobile')}
                />
              </PatientField>
              <PatientField id="p-email" label={t('patients.fields.email')} error={errors.email}>
                <Input
                  id="p-email"
                  type="email"
                  className="h-11"
                  aria-invalid={!!errors.email}
                  {...register('email')}
                />
              </PatientField>
            </>
          )}
        </div>
      </FormSection>

      {minor && (
        <FormSection title={t('patients.form.guardian')}>
          <p className="text-sm text-muted-foreground">{t('patients.form.guardianNeeded')}</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <PatientField
              id="p-guardianName"
              label={t('patients.fields.guardianName')}
              error={errors.guardianName}
            >
              <Input
                id="p-guardianName"
                className="h-11"
                aria-invalid={!!errors.guardianName}
                {...register('guardianName')}
              />
            </PatientField>
            <PatientField
              id="p-guardianRelation"
              label={t('patients.fields.guardianRelation')}
              error={errors.guardianRelation}
            >
              <Input
                id="p-guardianRelation"
                className="h-11"
                aria-invalid={!!errors.guardianRelation}
                {...register('guardianRelation')}
              />
            </PatientField>
            <PatientField
              id="p-guardianMobile"
              label={t('patients.fields.guardianMobile')}
              error={errors.guardianMobile}
            >
              <Input
                id="p-guardianMobile"
                type="tel"
                className="h-11"
                aria-invalid={!!errors.guardianMobile}
                {...register('guardianMobile')}
              />
            </PatientField>
          </div>
        </FormSection>
      )}

      {showAll && (
        <>
          <FormSection title={t('patients.form.address')}>
            <PatientField
              id="p-addressLine"
              label={t('patients.fields.addressLine')}
              error={errors.addressLine}
            >
              <Input
                id="p-addressLine"
                className="h-11"
                aria-invalid={!!errors.addressLine}
                {...register('addressLine')}
              />
            </PatientField>
            <div className="grid gap-4 sm:grid-cols-4">
              <PatientField id="p-city" label={t('patients.fields.city')} error={errors.city}>
                <Input id="p-city" className="h-11" aria-invalid={!!errors.city} {...register('city')} />
              </PatientField>
              <PatientField id="p-district" label={t('patients.fields.district')} error={errors.district}>
                <Input
                  id="p-district"
                  className="h-11"
                  aria-invalid={!!errors.district}
                  {...register('district')}
                />
              </PatientField>
              <PatientField id="p-state" label={t('patients.fields.state')} error={errors.state}>
                <Input id="p-state" className="h-11" aria-invalid={!!errors.state} {...register('state')} />
              </PatientField>
              <PatientField id="p-pincode" label={t('patients.fields.pincode')} error={errors.pincode}>
                <Input
                  id="p-pincode"
                  inputMode="numeric"
                  className="h-11"
                  aria-invalid={!!errors.pincode}
                  {...register('pincode')}
                />
              </PatientField>
            </div>
          </FormSection>

          <FormSection title={t('patients.form.emergency')}>
            <div className="grid gap-4 sm:grid-cols-3">
              <PatientField
                id="p-emergencyContactName"
                label={t('patients.fields.emergencyContactName')}
                error={errors.emergencyContactName}
              >
                <Input
                  id="p-emergencyContactName"
                  className="h-11"
                  aria-invalid={!!errors.emergencyContactName}
                  {...register('emergencyContactName')}
                />
              </PatientField>
              <PatientField
                id="p-emergencyContactRelation"
                label={t('patients.fields.emergencyContactRelation')}
              >
                <Input
                  id="p-emergencyContactRelation"
                  className="h-11"
                  {...register('emergencyContactRelation')}
                />
              </PatientField>
              <PatientField
                id="p-emergencyContactMobile"
                label={t('patients.fields.emergencyContactMobile')}
                error={errors.emergencyContactMobile}
              >
                <Input
                  id="p-emergencyContactMobile"
                  type="tel"
                  className="h-11"
                  aria-invalid={!!errors.emergencyContactMobile}
                  {...register('emergencyContactMobile')}
                />
              </PatientField>
            </div>
          </FormSection>
        </>
      )}

      <FormSection title={t('patients.form.other')}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <PatientField id="p-category" label={t('patients.fields.category')}>
            <NativeSelect
              id="p-category"
              options={options(CATEGORIES, 'category')}
              {...register('category')}
            />
          </PatientField>
          <PatientField id="p-defaultPayer" label={t('patients.fields.defaultPayer')}>
            <NativeSelect
              id="p-defaultPayer"
              options={options(PAYERS, 'payer')}
              {...register('defaultPayer')}
            />
          </PatientField>
          {showAll && (
            <>
              <PatientField id="p-bloodGroup" label={t('patients.fields.bloodGroup')}>
                <NativeSelect
                  id="p-bloodGroup"
                  options={options(BLOOD_GROUPS, 'blood')}
                  emptyLabel="—"
                  {...register('bloodGroup')}
                />
              </PatientField>
              <PatientField id="p-maritalStatus" label={t('patients.fields.maritalStatus')}>
                <NativeSelect
                  id="p-maritalStatus"
                  options={options(MARITAL_STATUSES, 'marital')}
                  emptyLabel="—"
                  {...register('maritalStatus')}
                />
              </PatientField>
            </>
          )}
        </div>
        {showAll && (
          <div className="flex items-center gap-2">
            <Checkbox
              id="p-isMlc"
              checked={values.isMlc}
              onCheckedChange={(c) => setValue('isMlc', c === true, { shouldDirty: true })}
            />
            <Label htmlFor="p-isMlc">{t('patients.fields.isMlc')}</Label>
          </div>
        )}
      </FormSection>
    </div>
  );
}
