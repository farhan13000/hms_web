import { zodResolver } from '@hookform/resolvers/zod';
import type { TFunction } from 'i18next';
import { Activity } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { useRecordEmrVitals } from '@/api/generated/emr/emr';
import type { EmrRecordVitals, EmrVitals } from '@/api/generated/model';
import { fieldErrorsOf, problemOf } from '@/api/problem';
import { usePermission } from '@/auth/usePermission';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { applyApiError, errorText } from '@/lib/form-errors';
import { cn } from '@/lib/utils';
import { emrError } from './consult';

const FIELDS = [
  'temperatureF',
  'pulse',
  'bpSystolic',
  'bpDiastolic',
  'respRate',
  'spo2',
  'weightKg',
  'heightCm',
] as const;
type Field = (typeof FIELDS)[number];
const DECIMALS: Partial<Record<Field, true>> = { temperatureF: true, weightKg: true, heightCm: true };

const num = (decimals: boolean) =>
  z
    .string()
    .trim()
    .refine((v) => !v || (decimals ? /^\d{1,3}(\.\d)?$/ : /^\d{1,3}$/).test(v), 'emr.errors.number');
const schema = z
  .object(
    Object.fromEntries(FIELDS.map((f) => [f, num(!!DECIMALS[f])])) as Record<Field, ReturnType<typeof num>>,
  )
  .refine((v) => FIELDS.some((f) => v[f]), { path: ['temperatureF'], message: 'emr.errors.vitalsEmpty' });
type Values = z.infer<typeof schema>;
const empty = Object.fromEntries(FIELDS.map((f) => [f, ''])) as Values;

const toBody = (v: Values): EmrRecordVitals =>
  Object.fromEntries(FIELDS.filter((f) => v[f]).map((f) => [f, Number(v[f])])) as EmrRecordVitals;

/** "120/80 · 72 /min · 98.6 °F …": the newest vitals in one line. */
function summary(t: TFunction, v: EmrVitals): string {
  const parts: string[] = [];
  if (v.bpSystolic !== null && v.bpDiastolic !== null)
    parts.push(t('emr.vitals.show.bp', { s: v.bpSystolic, d: v.bpDiastolic }));
  if (v.pulse !== null) parts.push(t('emr.vitals.show.pulse', { v: v.pulse }));
  if (v.temperatureF !== null) parts.push(t('emr.vitals.show.temp', { v: v.temperatureF }));
  if (v.spo2 !== null) parts.push(t('emr.vitals.show.spo2', { v: v.spo2 }));
  if (v.respRate !== null) parts.push(t('emr.vitals.show.rr', { v: v.respRate }));
  if (v.weightKg !== null) parts.push(t('emr.vitals.show.weight', { v: v.weightKg }));
  if (v.bmi !== null) parts.push(t('emr.vitals.show.bmi', { v: v.bmi }));
  return parts.join(' · ');
}

/** The newest vitals, and a short form to record new ones (nurse or doctor). */
export function VitalsCard({
  visitId,
  vitals,
  open,
  onRecorded,
}: {
  visitId: string;
  vitals: EmrVitals[];
  /** the visit is still open (vitals cannot be added to a completed visit) */
  open: boolean;
  onRecorded: () => void;
}) {
  const { t } = useTranslation();
  const canNurse = usePermission('nursing.vitals.record');
  const canDoctor = usePermission('emr.write');
  const [adding, setAdding] = useState(false);
  const [unusual, setUnusual] = useState<string[] | null>(null);
  const record = useRecordEmrVitals();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: empty });
  const latest = vitals[0];

  const send = (values: Values, confirmOutOfRange: boolean) =>
    record.mutate(
      { visitId, data: { ...toBody(values), confirmOutOfRange } },
      {
        onSuccess: () => {
          toast.success(t('emr.vitals.saved'));
          setUnusual(null);
          setAdding(false);
          form.reset(empty);
          onRecorded();
        },
        onError: (err) => {
          const problem = problemOf(err);
          if (problem?.code === 'VITALS_OUT_OF_RANGE') {
            setUnusual(Object.keys(fieldErrorsOf(problem)).map((f) => t(`emr.vitals.fields.${f}`)));
            return;
          }
          const top = applyApiError(form, err, { fields: Object.fromEntries(FIELDS.map((f) => [f, true])) });
          if (top) toast.error(emrError(t, err));
        },
      },
    );

  return (
    <section aria-labelledby="vitals-title" className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Activity className="size-4 text-clinical" aria-hidden />
        <h2 id="vitals-title" className="font-semibold">
          {t('emr.vitals.title')}
        </h2>
        {open && (canNurse || canDoctor) && !adding && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto min-h-9"
            onClick={() => setAdding(true)}
          >
            {t('emr.vitals.add')}
          </Button>
        )}
      </div>
      {latest ? (
        <p className={cn('text-sm', latest.outOfRange && 'text-amber-700')} data-testid="vitals-latest">
          {summary(t, latest)}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{t('emr.vitals.none')}</p>
      )}
      {adding && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.stopPropagation();
            void form.handleSubmit((v) => send(v, false))(e);
          }}
        >
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {FIELDS.map((f, i) => {
              const error = form.formState.errors[f];
              return (
                <label key={f} className="space-y-1 text-xs text-muted-foreground">
                  {t(`emr.vitals.fields.${f}`)}
                  <Input
                    inputMode="decimal"
                    autoFocus={i === 0}
                    aria-invalid={!!error}
                    {...form.register(f)}
                  />
                  {error && <span className="text-destructive">{errorText(error.message)}</span>}
                </label>
              );
            })}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setAdding(false)}
              disabled={record.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={record.isPending}>
              {record.isPending ? t('common.saving') : t('emr.vitals.save')}
            </Button>
          </div>
        </form>
      )}
      <ConfirmDialog
        open={unusual !== null}
        onOpenChange={(o) => !o && setUnusual(null)}
        title={t('emr.vitals.unusualTitle')}
        description={t('emr.vitals.unusual', { fields: (unusual ?? []).join(', ') })}
        confirmLabel={t('emr.vitals.confirmSave')}
        pending={record.isPending}
        onConfirm={() => send(form.getValues(), true)}
      />
    </section>
  );
}
