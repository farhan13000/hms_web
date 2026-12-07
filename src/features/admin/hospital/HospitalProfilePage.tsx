import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  getGetHospitalProfileQueryKey,
  getGetPublicHospitalQueryKey,
  updateHospitalProfile,
  useGetHospitalProfile,
} from '@/api/generated/masters-hospital/masters-hospital';
import type { HospitalProfile } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { DateText } from '@/components/hms/DateText';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { nameSchema, optionalText } from '@/features/admin/masters/schemas';
import { applyApiError } from '@/lib/form-errors';

// The same rules as hms-api (UpdateHospitalProfileRequest).
const schema = z.object({
  name: nameSchema,
  address: z.string().trim().max(500, 'masters.errors.tooLong'),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v), 'hospital.errors.gstin')
    .transform((v) => (v === '' ? null : v)),
  phone: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[0-9+\- ]{6,20}$/.test(v), 'hospital.errors.phone')
    .transform((v) => (v === '' ? null : v)),
  email: z
    .string()
    .trim()
    .refine((v) => v === '' || z.email().safeParse(v).success, 'hospital.errors.email')
    .transform((v) => (v === '' ? null : v)),
  registrationNo: optionalText(60),
});
type Values = z.input<typeof schema>;

/**
 * Admin > Hospital profile: the name, address and GSTIN printed on bills and shown on the login page.
 * On a new installation the API answers 404 HOSPITAL_PROFILE_NOT_SET: the page then shows an empty form.
 */
export function HospitalProfilePage() {
  const { t } = useTranslation();
  const profile = useGetHospitalProfile({
    query: { retry: (count, error) => problemOf(error)?.status !== 404 && count < 1 },
  });
  const notSet = problemOf(profile.error)?.code === 'HOSPITAL_PROFILE_NOT_SET';

  return (
    <>
      <PageHeader title={t('hospital.title')} description={t('hospital.description')} />
      {profile.isPending ? (
        <Card className="max-w-3xl">
          <CardContent className="space-y-4">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </CardContent>
        </Card>
      ) : profile.isError && !notSet ? (
        <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
      ) : (
        <ProfileForm key={profile.data?.updatedAt ?? 'new'} profile={profile.data} />
      )}
    </>
  );
}

function ProfileForm({ profile }: { profile?: HospitalProfile }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: profile?.name ?? '',
      address: profile?.address ?? '',
      gstin: profile?.gstin ?? '',
      phone: profile?.phone ?? '',
      email: profile?.email ?? '',
      registrationNo: profile?.registrationNo ?? '',
    },
  });
  const { errors, isSubmitting, isDirty } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const saved = await updateHospitalProfile(values);
      queryClient.setQueryData(getGetHospitalProfileQueryKey(), saved);
      await queryClient.invalidateQueries({ queryKey: getGetPublicHospitalQueryKey() });
      toast.success(t('hospital.saved'));
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          fields: {
            name: true,
            address: true,
            gstin: 'hospital.errors.gstin',
            phone: 'hospital.errors.phone',
            email: 'hospital.errors.email',
            registrationNo: true,
          },
        }),
      );
    }
  });

  return (
    <Card className="max-w-3xl">
      <CardContent>
        <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
          {!profile && (
            <p className="flex gap-2 rounded-md bg-sky-50 p-3 text-sm text-sky-900">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t('hospital.notSet')}
            </p>
          )}
          {formError && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {formError}
            </p>
          )}
          <FormField id="hospital-name" label={t('hospital.fields.name')} error={errors.name}>
            <Input
              id="hospital-name"
              autoFocus
              className="h-11"
              aria-invalid={!!errors.name}
              {...form.register('name')}
            />
          </FormField>
          <FormField id="hospital-address" label={t('hospital.fields.address')} error={errors.address}>
            <Textarea id="hospital-address" rows={3} {...form.register('address')} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="hospital-gstin"
              label={t('hospital.fields.gstin')}
              error={errors.gstin}
              hint={t('hospital.hints.gstin')}
            >
              <Input
                id="hospital-gstin"
                maxLength={15}
                spellCheck={false}
                className="h-11 font-mono uppercase"
                aria-invalid={!!errors.gstin}
                {...form.register('gstin')}
              />
            </FormField>
            <FormField
              id="hospital-registration"
              label={t('hospital.fields.registrationNo')}
              error={errors.registrationNo}
              hint={t('hospital.hints.registrationNo')}
            >
              <Input id="hospital-registration" className="h-11" {...form.register('registrationNo')} />
            </FormField>
            <FormField id="hospital-phone" label={t('hospital.fields.phone')} error={errors.phone}>
              <Input
                id="hospital-phone"
                inputMode="tel"
                className="h-11"
                aria-invalid={!!errors.phone}
                {...form.register('phone')}
              />
            </FormField>
            <FormField id="hospital-email" label={t('hospital.fields.email')} error={errors.email}>
              <Input
                id="hospital-email"
                type="email"
                className="h-11"
                aria-invalid={!!errors.email}
                {...form.register('email')}
              />
            </FormField>
          </div>
          <p className="text-sm text-muted-foreground">{t('hospital.logoLater')}</p>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {profile && (
              <span className="text-sm text-muted-foreground">
                {t('hospital.lastSaved')} <DateText value={profile.updatedAt} withTime />
              </span>
            )}
            <Button type="submit" className="min-h-11" disabled={isSubmitting || (!!profile && !isDirty)}>
              {isSubmitting ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
