import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { useNursingIoChart, useRecordNursingIo } from '@/api/generated/nursing/nursing';
import { usePermissions } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { applyApiError, errorText } from '@/lib/form-errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { IO_KINDS, signedMl } from './forms';
import { invalidateNursing } from './utils';

const QUICK_ML = [50, 100, 200, 500] as const;

const schema = z.object({
  direction: z.enum(['INTAKE', 'OUTPUT']),
  kind: z.enum(['ORAL', 'IV', 'RT_FEED', 'BLOOD', 'URINE', 'DRAIN', 'VOMIT', 'STOOL', 'ASPIRATE', 'OTHER']),
  volumeMl: z
    .string()
    .trim()
    .refine((v) => /^\d{1,5}$/.test(v) && Number(v) >= 1 && Number(v) <= 20_000, 'ward.io.volumeInvalid'),
  note: z.string().trim().max(300),
});
type Values = z.infer<typeof schema>;

/**
 * Intake / output (M04 W6): pick in or out, the kind, the millilitres (or a quick amount), Enter saves. The table
 * shows each I/O day (from the hospital's day-start hour) with intake, output and the balance.
 */
export function IoTab({ admissionId, live }: { admissionId: string; live: boolean }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const id = useId();
  const queryClient = useQueryClient();
  const chart = useNursingIoChart(admissionId);
  const record = useRecordNursingIo();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { direction: 'INTAKE', kind: 'ORAL', volumeMl: '', note: '' },
  });
  const direction = useWatch({ control: form.control, name: 'direction' });
  const kind = useWatch({ control: form.control, name: 'kind' });
  const canRecord = live && has('nursing.notes.write');

  const submit = form.handleSubmit((v) =>
    record.mutate(
      {
        admissionId,
        data: { direction: v.direction, kind: v.kind, volumeMl: Number(v.volumeMl), note: v.note },
      },
      {
        onSuccess: () => {
          toast.success(t('ward.io.saved'));
          form.reset({ ...v, volumeMl: '', note: '' });
          void invalidateNursing(queryClient);
        },
        onError: (err) => {
          const top = applyApiError(form, err, { fields: { volumeMl: true, kind: true, note: true } });
          if (top) toast.error(top);
        },
      },
    ),
  );

  return (
    <div className="space-y-4">
      {canRecord && (
        <form
          aria-label={t('ward.io.entry')}
          className="space-y-3 rounded-lg border bg-background p-3"
          onSubmit={(e) => void submit(e)}
        >
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('ward.io.direction')}>
            {(['INTAKE', 'OUTPUT'] as const).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={direction === d}
                onClick={() => {
                  form.setValue('direction', d);
                  form.setValue('kind', IO_KINDS[d][0]);
                }}
                className={cn(
                  'min-h-11 rounded-md border px-4 font-medium',
                  direction === d ? 'bg-clinical text-white' : 'hover:bg-muted',
                )}
              >
                {t(`ward.io.dir.${d}`)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('ward.io.kind')}>
            {IO_KINDS[direction].map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => form.setValue('kind', k)}
                className={cn(
                  'min-h-11 rounded-full border px-4 text-sm',
                  kind === k ? 'border-clinical bg-clinical/10 font-semibold' : 'hover:bg-muted',
                )}
              >
                {t(`ward.io.kinds.${k}`)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex w-32 flex-col gap-1 text-sm font-medium" htmlFor={`${id}-ml`}>
              {t('ward.io.volume')}
              <Input
                id={`${id}-ml`}
                inputMode="numeric"
                autoFocus
                className="h-11 text-base"
                aria-invalid={!!form.formState.errors.volumeMl}
                {...form.register('volumeMl')}
              />
            </label>
            {QUICK_ML.map((ml) => (
              <Button
                key={ml}
                type="button"
                variant="outline"
                className="min-h-11"
                tabIndex={-1}
                onClick={() => form.setValue('volumeMl', String(ml))}
              >
                {ml}
              </Button>
            ))}
            <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-medium" htmlFor={`${id}-note`}>
              {t('ward.io.note')}
              <Input id={`${id}-note`} className="h-11" {...form.register('note')} />
            </label>
            <Button type="submit" className="min-h-11" disabled={record.isPending}>
              {record.isPending ? t('common.saving') : t('ward.io.save')}
            </Button>
          </div>
          {form.formState.errors.volumeMl && (
            <p role="alert" className="text-sm text-destructive">
              {errorText(form.formState.errors.volumeMl.message)}
            </p>
          )}
        </form>
      )}
      {chart.isPending ? (
        <Skeleton className="h-48" />
      ) : chart.isError ? (
        <ErrorState error={chart.error} onRetry={() => void chart.refetch()} />
      ) : chart.data.items.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground">{t('ward.io.empty')}</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <caption className="p-2 text-left text-sm font-medium">
                {t('ward.io.balanceTitle', { time: chart.data.dayStart })}
              </caption>
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="p-2">{t('ward.io.day')}</th>
                  <th className="p-2 text-right">{t('ward.io.dir.INTAKE')}</th>
                  <th className="p-2 text-right">{t('ward.io.dir.OUTPUT')}</th>
                  <th className="p-2 text-right">{t('ward.io.balance')}</th>
                  <th className="p-2">{t('ward.io.byKind')}</th>
                </tr>
              </thead>
              <tbody>
                {[...chart.data.days].reverse().map((d) => (
                  <tr key={d.day} className="border-t">
                    <td className="p-2">{formatDate(d.day)}</td>
                    <td className="p-2 text-right tabular-nums">{d.intakeMl.toLocaleString('en-IN')} ml</td>
                    <td className="p-2 text-right tabular-nums">{d.outputMl.toLocaleString('en-IN')} ml</td>
                    <td
                      className={cn(
                        'p-2 text-right font-semibold tabular-nums',
                        d.balanceMl < 0 && 'text-red-700',
                      )}
                    >
                      {signedMl(d.balanceMl)}
                    </td>
                    <td className="p-2 text-xs text-muted-foreground">
                      {Object.entries(d.byKind)
                        .map(([k, ml]) => `${t(`ward.io.kinds.${k.split(':').at(-1) ?? k}`)} ${ml}`)
                        .join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y rounded-lg border text-sm" aria-label={t('ward.io.entries')}>
            {[...chart.data.items].reverse().map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-4 p-2">
                <span className="w-36 text-muted-foreground">{formatDateTime(e.at)}</span>
                <span className={cn('w-20 font-medium', e.direction === 'OUTPUT' && 'text-amber-800')}>
                  {t(`ward.io.dir.${e.direction}`)}
                </span>
                <span className="w-28">{t(`ward.io.kinds.${e.kind}`)}</span>
                <span className="w-20 text-right tabular-nums">{e.volumeMl} ml</span>
                <span className="flex-1">{e.note}</span>
                <span className="text-muted-foreground">{e.recordedBy.name}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
