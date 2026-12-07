import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import type { NumberingFormat } from '@/api/generated/model';
import {
  getListNumberingFormatsQueryKey,
  updateNumberingFormat,
  useListNumberingFormats,
} from '@/api/generated/settings/settings';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/features/admin/masters/fields';
import { applyApiError } from '@/lib/form-errors';
import { formatNumber } from './preview';

// The same rules as hms-api (UpdateNumberingFormatRequest).
const schema = z.object({
  prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9-]{0,9}$/, 'numbering.errors.prefix'),
  padding: z.number().int().min(3).max(10),
});
type Values = z.input<typeof schema>;
const PADDINGS = [3, 4, 5, 6, 7, 8, 9, 10];

/**
 * Admin > Numbering formats: how bill, receipt and UHID numbers look this financial year. Changing the prefix or
 * the number of digits never resets or moves back the count: the next number continues from where it is.
 */
export function NumberingPage() {
  const { t } = useTranslation();
  const formats = useListNumberingFormats();
  return (
    <>
      <PageHeader title={t('numbering.title')} description={t('numbering.description')} />
      {formats.isPending ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : formats.isError ? (
        <ErrorState error={formats.error} onRetry={() => void formats.refetch()} />
      ) : (
        <div className="space-y-3">
          {formats.data.map((f) => (
            <FormatRow key={`${f.docType}:${f.prefix}:${f.padding}`} format={f} />
          ))}
        </div>
      )}
    </>
  );
}

function FormatRow({ format }: { format: NumberingFormat }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { prefix: format.prefix, padding: format.padding },
  });
  const { errors, isSubmitting, isDirty } = form.formState;
  // useWatch re-renders this row as the user types, for the live preview
  const prefix = useWatch({ control: form.control, name: 'prefix' }).trim().toUpperCase();
  const padding = useWatch({ control: form.control, name: 'padding' });
  const id = `numbering-${format.docType}`;

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const saved = await updateNumberingFormat(format.docType, values);
      queryClient.setQueryData<NumberingFormat[]>(getListNumberingFormatsQueryKey(), (list) =>
        list?.map((f) => (f.docType === saved.docType ? saved : f)),
      );
      toast.success(t('numbering.saved', { label: t(`numbering.docTypes.${format.docType}`) }));
    } catch (error) {
      setFormError(
        applyApiError(form, error, { fields: { prefix: 'numbering.errors.prefix', padding: true } }),
      );
    }
  });

  return (
    <Card>
      <CardContent>
        <form
          onSubmit={(e) => void onSubmit(e)}
          noValidate
          aria-label={t(`numbering.docTypes.${format.docType}`)}
          className="grid items-start gap-4 md:grid-cols-[minmax(10rem,1fr)_9rem_8rem_minmax(12rem,1.2fr)_auto]"
        >
          <div className="space-y-1">
            <p className="font-medium">{t(`numbering.docTypes.${format.docType}`)}</p>
            <p className="text-sm text-muted-foreground">
              {t('numbering.year', { fy: format.fy })} ·{' '}
              {t('numbering.used', { count: format.nextValue - 1 })}
            </p>
          </div>
          <FormField id={`${id}-prefix`} label={t('numbering.prefix')} error={errors.prefix}>
            <Input
              id={`${id}-prefix`}
              maxLength={10}
              spellCheck={false}
              className="h-11 font-mono uppercase"
              aria-invalid={!!errors.prefix}
              {...form.register('prefix')}
            />
          </FormField>
          <FormField id={`${id}-padding`} label={t('numbering.padding')}>
            <Controller
              control={form.control}
              name="padding"
              render={({ field }) => (
                <Select value={String(field.value)} onValueChange={(v) => field.onChange(Number(v))}>
                  <SelectTrigger id={`${id}-padding`} className="min-h-11 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PADDINGS.map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('numbering.next')}</p>
            <p
              className="flex min-h-11 items-center font-mono text-lg font-semibold"
              data-testid={`${id}-preview`}
            >
              {formatNumber(prefix || '?', format.fy, format.nextValue, padding)}
            </p>
          </div>
          <div className="flex md:pt-7">
            <Button type="submit" className="min-h-11" disabled={isSubmitting || !isDirty}>
              {isSubmitting ? t('common.saving') : t('common.save')}
            </Button>
          </div>
          {formError && (
            <p
              role="alert"
              className="rounded-md bg-destructive/10 p-3 text-sm text-destructive md:col-span-5"
            >
              {formError}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
