import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FileText, Plus, Printer, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  emrDischargeSummaryPdf,
  useAddEmrDischargeSummaryAddendum,
  useGetEmrDischargeSummary,
  useSaveEmrDischargeSummary,
  useSignEmrDischargeSummary,
  useStartEmrDischargeSummary,
} from '@/api/generated/emr-inpatient/emr-inpatient';
import type { EmrDischargeSummary, IpdAdmissionDetail } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { usePermissions } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { printPdf } from '@/features/billing/utils';
import { AddendumFormDialog } from '@/features/emr/AddendumDialog';
import { ADVICE_PHRASES, addText, TIMINGS } from '@/features/emr/consult';
import { Chips } from '@/features/emr/RxGrid';
import { NativeSelect } from '@/features/patients/fields';
import { formatDate, formatDateTime } from '@/lib/format';
import {
  emptyMed,
  fromSummary,
  SUMMARY_TEXTS as TEXTS,
  summaryBody,
  summarySchema as schema,
  type SummaryValues as Values,
} from './forms';
import { invalidateInpatient, problemCode, wardErrorText } from './utils';

/**
 * The discharge summary (M04 W7): "Start" fills it from the admission (diagnosis, notes, investigations, current
 * medicines); the doctor edits it (Ctrl+S saves), then signs it once discharge is advised (Ctrl+Enter). A signed
 * summary is locked: print the A4 PDF, corrections as addenda.
 */
export function DischargeSummaryTab({ a }: { a: IpdAdmissionDetail }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const query = useGetEmrDischargeSummary(a.id, { query: { retry: false } });
  const start = useStartEmrDischargeSummary();
  const canWrite = has('emr.write') && a.status !== 'CANCELLED';

  if (query.isPending) return <Skeleton className="h-64" />;
  if (query.isError) {
    if (problemCode(query.error) !== 'SUMMARY_NOT_FOUND') {
      return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    }
    return (
      <EmptyState
        icon={FileText}
        title={t('ward.summary.notStarted')}
        description={t('ward.summary.notStartedText')}
        action={
          canWrite ? (
            <Button
              className="min-h-11"
              disabled={start.isPending}
              onClick={() =>
                start.mutate(
                  { admissionId: a.id },
                  {
                    onSuccess: () => void invalidateInpatient(queryClient),
                    onError: (err) => toast.error(wardErrorText(t, err)),
                  },
                )
              }
            >
              {start.isPending ? t('common.saving') : t('ward.summary.start')}
            </Button>
          ) : undefined
        }
      />
    );
  }
  const s = query.data;
  return s.status === 'SIGNED' || !canWrite ? (
    <SignedSummary s={s} canWrite={canWrite} />
  ) : (
    <SummaryEditor key={s.id} a={a} s={s} canSign={has('emr.sign')} />
  );
}

function SummaryEditor({
  a,
  s,
  canSign,
}: {
  a: IpdAdmissionDetail;
  s: EmrDischargeSummary;
  canSign: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const save = useSaveEmrDischargeSummary();
  const sign = useSignEmrDischargeSummary();
  const [missing, setMissing] = useState<string[]>([]);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: fromSummary(s) });
  const meds = useFieldArray({ control: form.control, name: 'medications' });
  const errors = form.formState.errors;
  const advised = a.status === 'DISCHARGE_ADVISED' || a.status === 'DISCHARGED';
  const busy = save.isPending || sign.isPending;

  const doSave = async (v: Values) => {
    try {
      await save.mutateAsync({ admissionId: a.id, data: summaryBody(v) });
      void invalidateInpatient(queryClient);
      return true;
    } catch (err) {
      toast.error(wardErrorText(t, err));
      return false;
    }
  };
  const saveDraft = form.handleSubmit(async (v) => {
    if (await doSave(v)) toast.success(t('ward.summary.saved'));
  });
  const saveAndSign = form.handleSubmit(async (v) => {
    setMissing([]);
    if (!(await doSave(v))) return;
    try {
      await sign.mutateAsync({ admissionId: a.id });
      toast.success(t('ward.summary.signed'));
      void invalidateInpatient(queryClient);
    } catch (err) {
      if (problemCode(err) === 'SUMMARY_INCOMPLETE') {
        const list = problemOf(err)?.errors ?? [];
        setMissing(list.map((e) => e.message));
        for (const e of list) {
          const field = e.path.replace(/^body\./, '') as keyof Values;
          if (field in v) form.setError(field, { message: e.message });
        }
      } else toast.error(wardErrorText(t, err));
    }
  });

  const text = (
    k: (typeof TEXTS)[number] | 'otherDiagnoses' | 'adviceEn' | 'adviceHi' | 'followUpNote',
    rows = 3,
  ) => (
    <FormField id={`${id}-${k}`} label={t(`ward.summary.f.${k}`)} error={errors[k]}>
      <Textarea id={`${id}-${k}`} rows={rows} {...form.register(k)} />
    </FormField>
  );

  return (
    <form
      aria-label={t('ward.summary.title')}
      className="space-y-4"
      onSubmit={(e) => void saveDraft(e)}
      onKeyDown={(e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        if (e.key === 's' || e.key === 'S') {
          e.preventDefault();
          void saveDraft();
        } else if (e.key === 'Enter' && canSign && advised) {
          e.preventDefault();
          void saveAndSign();
        }
      }}
    >
      {!advised && (
        <p role="status" className="rounded-md border border-amber-400 bg-amber-50 p-3 text-amber-950">
          {t('ward.summary.adviseFirst')}
        </p>
      )}
      {missing.length > 0 && (
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-red-900">
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="size-4" aria-hidden />
            {t('ward.summary.missing')}
          </p>
          <ul className="list-disc pl-6">
            {missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      <section className="grid gap-3 rounded-lg border bg-background p-4 md:grid-cols-[2fr_1fr]">
        <FormField id={`${id}-dx`} label={t('ward.summary.f.finalDiagnosis')} error={errors.finalDiagnosis}>
          <Input id={`${id}-dx`} className="h-11" autoFocus {...form.register('finalDiagnosis')} />
        </FormField>
        <FormField id={`${id}-icd`} label={t('ward.summary.f.icd10Code')} error={errors.icd10Code}>
          <Input
            id={`${id}-icd`}
            className="h-11 font-mono uppercase"
            placeholder="J18.9"
            {...form.register('icd10Code')}
          />
        </FormField>
        <div className="md:col-span-2">{text('otherDiagnoses', 2)}</div>
      </section>
      <section className="grid gap-3 rounded-lg border bg-background p-4 md:grid-cols-2">
        {TEXTS.map((k) => (
          <div key={k}>{text(k, k === 'hospitalCourse' || k === 'investigations' ? 5 : 3)}</div>
        ))}
      </section>
      <section
        aria-label={t('ward.summary.f.medications')}
        className="space-y-2 rounded-lg border bg-background p-4"
      >
        <h3 className="font-semibold">{t('ward.summary.f.medications')}</h3>
        {meds.fields.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('ward.summary.noMeds')}</p>
        )}
        {meds.fields.map((f, i) => (
          <div key={f.id} className="grid gap-2 border-b pb-2 sm:grid-cols-[2fr_1fr_1fr_1fr_5rem_2fr_auto]">
            <Input
              aria-label={t('ward.summary.m.drug')}
              placeholder={t('ward.summary.m.drug')}
              className="h-11"
              {...form.register(`medications.${i}.drugName`)}
            />
            <Input
              aria-label={t('ward.summary.m.dose')}
              placeholder={t('ward.summary.m.dose')}
              className="h-11"
              {...form.register(`medications.${i}.dose`)}
            />
            <Input
              aria-label={t('ward.summary.m.frequency')}
              placeholder="1-0-1"
              className="h-11 font-mono"
              {...form.register(`medications.${i}.frequency`)}
            />
            <NativeSelect
              aria-label={t('ward.summary.m.timing')}
              options={TIMINGS.map((x) => [x, t(`emr.timing.${x}`)])}
              {...form.register(`medications.${i}.timing`)}
            />
            <Input
              aria-label={t('ward.summary.m.days')}
              placeholder={t('ward.summary.m.days')}
              inputMode="numeric"
              className="h-11"
              {...form.register(`medications.${i}.durationDays`)}
            />
            <Input
              aria-label={t('ward.summary.m.hindi')}
              placeholder={t('ward.summary.m.hindi')}
              lang="hi"
              className="h-11"
              {...form.register(`medications.${i}.instructionsHi`)}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label={t('ward.summary.m.remove')}
              onClick={() => meds.remove(i)}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" className="min-h-11" onClick={() => meds.append(emptyMed())}>
          <Plus className="size-4" aria-hidden />
          {t('ward.summary.m.add')}
        </Button>
      </section>
      <section className="grid gap-3 rounded-lg border bg-background p-4 md:grid-cols-2">
        {text('adviceEn', 4)}
        <div className="space-y-1">
          {text('adviceHi', 4)}
          <Chips
            label={t('ward.summary.f.adviceHi')}
            words={ADVICE_PHRASES}
            onPick={(w) => form.setValue('adviceHi', addText(form.getValues('adviceHi'), w, '\n'))}
          />
        </div>
        <FormField id={`${id}-fu`} label={t('ward.summary.f.followUpDate')}>
          <Input id={`${id}-fu`} type="date" className="h-11" {...form.register('followUpDate')} />
        </FormField>
        {text('followUpNote', 2)}
      </section>
      <div className="sticky bottom-2 flex flex-wrap items-center gap-2 rounded-lg border bg-background p-3 shadow">
        <Button type="submit" variant="outline" className="min-h-11" disabled={busy}>
          {t('ward.summary.save')} <kbd className="ml-1 text-xs text-muted-foreground">Ctrl+S</kbd>
        </Button>
        {canSign && (
          <Button
            type="button"
            className="min-h-11"
            disabled={busy || !advised}
            onClick={() => void saveAndSign()}
          >
            {t('ward.summary.sign')}{' '}
            <kbd className="ml-1 rounded bg-primary-foreground/20 px-1 text-xs">Ctrl+Enter</kbd>
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {t('ward.summary.updated', { name: s.updatedBy.name, time: formatDateTime(s.updatedAt) })}
        </span>
      </div>
    </form>
  );
}

function SignedSummary({ s, canWrite }: { s: EmrDischargeSummary; canWrite: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const addendum = useAddEmrDischargeSummaryAddendum();
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const signed = s.status === 'SIGNED';
  const print = async () => {
    setPrinting(true);
    try {
      printPdf(
        await emrDischargeSummaryPdf(s.admissionId, { size: 'A4' }),
        t('ward.summary.printTitle', { ipNo: s.ipNo }),
      );
    } catch (err) {
      toast.error(wardErrorText(t, err));
    } finally {
      setPrinting(false);
    }
  };
  const block = (label: string, value: string) =>
    value ? (
      <div>
        <dt className="text-sm font-semibold">{label}</dt>
        <dd className="whitespace-pre-wrap">{value}</dd>
      </div>
    ) : null;
  return (
    <article className="space-y-4 rounded-lg border bg-background p-4" aria-label={t('ward.summary.title')}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={signed ? 'success' : 'warning'}>
          {t(`ward.ipNotes.status.${s.status}`)}
        </StatusBadge>
        {s.signedBy && s.signedAt && (
          <span className="text-sm text-muted-foreground">
            {t('ward.summary.signedBy', { name: s.signedBy.name, time: formatDateTime(s.signedAt) })}
          </span>
        )}
        <span className="ml-auto flex gap-2">
          {signed && (
            <Button className="min-h-11" disabled={printing} onClick={() => void print()}>
              <Printer className="size-4" aria-hidden />
              {t('ward.summary.print')}
            </Button>
          )}
          {signed && canWrite && (
            <Button variant="outline" className="min-h-11" onClick={() => setOpen(true)}>
              {t('ward.ipNotes.addendum')}
            </Button>
          )}
        </span>
      </div>
      <dl className="grid gap-3 md:grid-cols-2">
        {block(
          t('ward.summary.f.finalDiagnosis'),
          `${s.finalDiagnosis}${s.icd10Code ? ` (${s.icd10Code})` : ''}`,
        )}
        {block(t('ward.summary.f.otherDiagnoses'), s.otherDiagnoses)}
        {TEXTS.map((k) => (
          <div key={k}>{block(t(`ward.summary.f.${k}`), s[k])}</div>
        ))}
        {block(t('ward.summary.f.adviceEn'), s.adviceEn)}
        {block(t('ward.summary.f.adviceHi'), s.adviceHi)}
        {block(
          t('ward.summary.f.followUpDate'),
          [s.followUpDate ? formatDate(s.followUpDate) : '', s.followUpNote].filter(Boolean).join(' · '),
        )}
      </dl>
      {s.medications.length > 0 && (
        <table className="w-full text-sm">
          <caption className="text-left font-semibold">{t('ward.summary.f.medications')}</caption>
          <tbody>
            {s.medications.map((m, i) => (
              <tr key={`${m.drugName}-${i}`} className="border-t">
                <td className="p-1 font-medium">{m.drugName}</td>
                <td className="p-1">{m.dose}</td>
                <td className="p-1 font-mono">{m.frequency}</td>
                <td className="p-1">{m.timing ? t(`emr.timing.${m.timing}`) : ''}</td>
                <td className="p-1">
                  {m.durationDays ? t('ward.orders.days', { count: m.durationDays }) : ''}
                </td>
                <td className="p-1" lang="hi">
                  {m.instructionsHi}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {s.addenda.map((x) => (
        <div key={x.id} className="rounded-md border-l-4 border-l-amber-500 bg-amber-50 p-2 text-sm">
          <p className="text-xs text-muted-foreground">
            {t('ward.ipNotes.addendumBy', { name: x.author.name, time: formatDateTime(x.at) })} · {x.reason}
          </p>
          <p className="whitespace-pre-wrap">{x.text}</p>
        </div>
      ))}
      <AddendumFormDialog
        open={open}
        onOpenChange={setOpen}
        onAdded={() => void invalidateInpatient(queryClient)}
        save={(data) => addendum.mutateAsync({ admissionId: s.admissionId, data })}
        pending={addendum.isPending}
      />
    </article>
  );
}
