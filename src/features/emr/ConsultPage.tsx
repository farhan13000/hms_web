import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, CheckCircle2, FileSignature, Printer, SkipForward, Stethoscope } from 'lucide-react';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import {
  getEmrPrescriptionPdf,
  useGetEmrVisitSummary,
  useSaveEmrNote,
  useSaveEmrPrescription,
  useSignEmrNote,
  useSignEmrPrescription,
} from '@/api/generated/emr/emr';
import type { EmrRxWarning, EmrVisitSummary } from '@/api/generated/model';
import { useCallNextOpdPatient, useCompleteOpdConsult, useStartOpdConsult } from '@/api/generated/opd/opd';
import { problemOf } from '@/api/problem';
import { useAuthStore } from '@/auth/store';
import { usePermission } from '@/auth/usePermission';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { ErrorState } from '@/components/hms/ErrorState';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { printPdf } from '@/features/billing/utils';
import { opdError, visitTone } from '@/features/opd/utils';
import { formatDateTime, formatTime } from '@/lib/format';
import { AddendumDialog } from './AddendumDialog';
import {
  clearDraft,
  consultSchema,
  emrError,
  fromNote,
  isComplete,
  lineErrors,
  loadDraft,
  loadPaper,
  noteBody,
  saveDraft,
  savePaper,
  toInput,
  type ConsultValues,
  type PaperSize,
  type RxLine,
} from './consult';
import { LabTestsSection } from '@/features/lab/DoctorLab';
import { NoteSection } from './NoteSection';
import { PastVisits } from './PastVisits';
import { RxGrid } from './RxGrid';
import { VitalsCard } from './VitalsCard';

/** Unsaved typing is sent at most this long after the last change. */
export const AUTOSAVE_MS = 20_000;

/** /opd/consult/:visitId, the doctor's consultation: vitals, note, prescription, sign & print, next patient. */
export function ConsultPage() {
  const { t } = useTranslation();
  const { visitId = '' } = useParams();
  const summary = useGetEmrVisitSummary(visitId, { query: { refetchOnWindowFocus: false } });
  if (summary.isLoading) {
    return (
      <div className="space-y-4" aria-label={t('common.loading')}>
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  if (summary.isError || !summary.data) {
    return <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />;
  }
  const s = summary.data;
  // a new form when the note or prescription is signed: it is rebuilt from the signed (locked) copy
  return (
    <Consult
      key={`${visitId}:${s.note?.status ?? '-'}:${s.prescription?.status ?? '-'}`}
      summary={s}
      reload={() => void summary.refetch()}
    />
  );
}

function Consult({ summary, reload }: { summary: EmrVisitSummary; reload: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((st) => st.user);
  const { visit, note, prescription } = summary;
  const visitId = visit.id;
  const noShow = visit.status === 'NO_SHOW';
  const noteSigned = note?.status === 'SIGNED';
  const rxSigned = prescription?.status === 'SIGNED';
  const canWrite = usePermission('emr.write');
  const canPrescribe = usePermission('emr.prescribe');
  const canSignPerm = usePermission('emr.sign');
  const canConsult = usePermission('opd.consult');
  const canCall = usePermission('opd.queue.call');
  const canOrderLab = usePermission('lab.order');
  const noteReadOnly = noShow || noteSigned || !canWrite;
  const rxReadOnly = noShow || rxSigned || !canPrescribe;
  const canSign = summary.canSign && canSignPerm && !noShow;

  // the draft in this tab wins over the server copy: it is what was typed after the last save
  const [restored] = useState(() => (noteReadOnly && rxReadOnly ? null : loadDraft(visitId)));
  const form = useForm<ConsultValues>({
    resolver: zodResolver(consultSchema),
    defaultValues: restored ?? fromNote(note, prescription?.items ?? []),
  });

  const dirty = useRef(restored !== null);
  const syncing = useRef(false);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const rxExists = useRef(!!prescription);
  const [sent, setSent] = useState<number[]>(() => (prescription?.items ?? []).map((_, i) => i));
  const [warnings, setWarnings] = useState<EmrRxWarning[]>(prescription?.warnings ?? []);
  const warningsNow = useRef(warnings);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmWarnings, setConfirmWarnings] = useState(false);
  const [confirmComplete, setConfirmComplete] = useState<null | 'complete' | 'next'>(null);
  const [addendum, setAddendum] = useState(false);
  const [busy, setBusy] = useState(false);
  const [paper, setPaper] = useState<PaperSize>(() => (user ? loadPaper(user.id) : 'A5'));

  const saveNote = useSaveEmrNote();
  const saveRx = useSaveEmrPrescription();
  const signNote = useSignEmrNote();
  const signRx = useSignEmrPrescription();
  const start = useStartOpdConsult();
  const complete = useCompleteOpdConsult();
  const callNext = useCallNextOpdPatient();

  useEffect(() => {
    if (restored) toast.info(t('emr.draftRestored'));
  }, [restored, t]);

  // every change: remember it in this tab and mark it for the next autosave
  useEffect(
    () =>
      form.subscribe({
        formState: { values: true },
        callback: () => {
          if (syncing.current) return;
          dirty.current = true;
          saveDraft(visitId, form.getValues());
        },
      }),
    [form, visitId],
  );

  /** Sends the note and the complete prescription lines. One save at a time; true when everything is saved. */
  const save = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) await inFlight.current;
    if (!dirty.current) return true;
    const run = (async () => {
      dirty.current = false;
      const values = form.getValues();
      const lines = values.items.map((l, i) => (isComplete(l) ? i : -1)).filter((i) => i >= 0);
      try {
        if (!noteReadOnly) await saveNote.mutateAsync({ visitId, data: noteBody(values) });
        if (!rxReadOnly && (lines.length > 0 || rxExists.current)) {
          const rx = await saveRx.mutateAsync({
            visitId,
            data: { items: lines.map((i) => toInput(values.items[i]!)) },
          });
          rxExists.current = true;
          setSent(lines);
          warningsNow.current = rx.warnings;
          setWarnings(rx.warnings);
          // the API knows the drug's name and schedule (a favourite line arrives without them)
          syncing.current = true;
          rx.items.forEach((item, n) => {
            const i = lines[n];
            if (i === undefined) return;
            form.setValue(`items.${i}.drugName`, item.drugName);
            form.setValue(`items.${i}.schedule`, item.schedule);
            form.clearErrors(`items.${i}`);
          });
          syncing.current = false;
        }
        setSavedAt(new Date());
        setSaveError(null);
        if (!dirty.current) clearDraft(visitId);
        return true;
      } catch (err) {
        dirty.current = true;
        for (const e of lineErrors(err, lines)) {
          form.setError(`items.${e.index}.${e.field}`, { message: e.message });
        }
        setSaveError(emrError(t, err));
        return false;
      }
    })();
    inFlight.current = run;
    try {
      return await run;
    } finally {
      inFlight.current = null;
    }
  }, [form, noteReadOnly, rxReadOnly, saveNote, saveRx, t, visitId]);

  // autosave every 20 s while something changed, and once more when the page closes
  const saveIfDirty = useEffectEvent(() => {
    if (dirty.current) void save();
  });
  useEffect(() => {
    if (noteReadOnly && rxReadOnly) return;
    const timer = setInterval(saveIfDirty, AUTOSAVE_MS);
    return () => {
      clearInterval(timer);
      saveIfDirty();
    };
  }, [noteReadOnly, rxReadOnly]);

  // warnings: form line index → the warnings that name it (the API counts only the lines it was sent)
  const warnedLines = useMemo(() => {
    const map = new Map<number, EmrRxWarning[]>();
    for (const w of warnings) {
      for (const n of w.lineNos) {
        const i = sent[n - 1];
        if (i !== undefined) map.set(i, [...(map.get(i) ?? []), w]);
      }
    }
    return map;
  }, [warnings, sent]);

  const print = async (rxId: string, size: PaperSize = paper) => {
    try {
      printPdf(await getEmrPrescriptionPdf(rxId, { size }), t('emr.print.title'));
    } catch (err) {
      toast.error(emrError(t, err));
    }
  };

  const sign = async () => {
    setConfirmWarnings(false);
    setBusy(true);
    try {
      if (!noteSigned) await signNote.mutateAsync({ visitId });
      let rxId = rxSigned ? prescription?.id : undefined;
      if (!rxSigned && rxExists.current && form.getValues('items').length > 0) {
        rxId = (await signRx.mutateAsync({ visitId })).id;
      }
      clearDraft(visitId);
      toast.success(t('emr.sign.done'));
      if (rxId) await print(rxId);
      reload();
    } catch (err) {
      toast.error(emrError(t, err));
      reload();
    } finally {
      setBusy(false);
    }
  };

  /** Sign & print: the full check, a last save, the warnings (if any) and then the signatures. */
  const signAndPrint = async () => {
    if (busy || !canSign) return;
    const ok = await form.trigger();
    if (!ok) {
      toast.error(t('emr.sign.fixErrors'));
      return;
    }
    dirty.current = true;
    if (!(await save())) {
      toast.error(t('emr.sign.saveFailed'));
      return;
    }
    if (!rxSigned && warningsNow.current.length > 0) setConfirmWarnings(true);
    else await sign();
  };

  const onShortcut = useEffectEvent(() => void signAndPrint());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        onShortcut();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const finish = async (next: boolean) => {
    setConfirmComplete(null);
    setBusy(true);
    try {
      await save();
      await complete.mutateAsync({ id: visitId });
      toast.success(t('opd.queue.completed'));
      if (!next) {
        void navigate('/opd/desk');
        return;
      }
      let called;
      try {
        called = await callNext.mutateAsync({ doctorId: visit.doctor.id });
      } catch (err) {
        toast.info(problemOf(err)?.code === 'QUEUE_EMPTY' ? t('emr.queueEmpty') : opdError(t, err));
        void navigate('/opd/desk');
        return;
      }
      await start.mutateAsync({ id: called.id });
      toast.success(t('opd.queue.calledToken', { token: called.token }));
      void navigate(`/opd/consult/${called.id}`);
    } catch (err) {
      toast.error(opdError(t, err));
    } finally {
      setBusy(false);
    }
  };
  const askFinish = (next: boolean) => {
    if (!noteSigned) setConfirmComplete(next ? 'next' : 'complete');
    else void finish(next);
  };

  const repeatRx = (lines: RxLine[]) => {
    const room = 30 - form.getValues('items').length;
    form.setValue('items', [...form.getValues('items'), ...lines.slice(0, room)], { shouldDirty: true });
    toast.success(t('emr.past.repeated', { count: Math.min(lines.length, room) }));
  };

  const startConsult = () =>
    start.mutate(
      { id: visitId },
      { onSuccess: () => reload(), onError: (err) => toast.error(opdError(t, err)) },
    );

  return (
    // a <div>, not a <form>: the vitals form sits inside, and Enter in a box must never sign
    <div className="space-y-4">
      {/* the patient: name + UHID + age / sex, and the alerts in red */}
      <section
        aria-label={t('emr.patient')}
        className="flex flex-wrap items-start gap-4 rounded-lg border border-l-4 border-l-clinical bg-background p-4"
      >
        <span className="font-mono text-3xl font-bold">{visit.token}</span>
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{visit.patient.fullName}</h1>
          <p className="flex flex-wrap gap-x-4 text-muted-foreground">
            <span className="font-mono font-semibold text-foreground">{visit.patient.uhid}</span>
            <span>
              {[
                visit.patient.ageYears !== null ? t('emr.age', { count: visit.patient.ageYears }) : null,
                t(`patients.gender.${visit.patient.gender}`, { defaultValue: visit.patient.gender }),
              ]
                .filter(Boolean)
                .join(' / ')}
            </span>
            <span>{visit.doctor.name}</span>
          </p>
          {summary.alerts.length > 0 && (
            <ul className="flex flex-wrap gap-2 pt-1" aria-label={t('emr.alerts')}>
              {summary.alerts.map((a) => (
                <li key={a.id}>
                  <StatusBadge tone={a.severity === 'HIGH' ? 'danger' : 'warning'}>
                    <AlertTriangle className="size-3.5" aria-hidden />
                    {a.text}
                  </StatusBadge>
                </li>
              ))}
            </ul>
          )}
        </div>
        <StatusBadge tone={visitTone[visit.status] ?? 'neutral'}>
          {t(`opd.visitStatus.${visit.status}`)}
        </StatusBadge>
      </section>

      {/* the action bar */}
      <div className="flex flex-wrap items-center gap-2">
        {visit.status === 'CALLED' && canConsult && (
          <Button type="button" className="min-h-11" disabled={start.isPending} onClick={startConsult}>
            <Stethoscope aria-hidden />
            {t('opd.queue.start')}
          </Button>
        )}
        <p className="text-sm text-muted-foreground" role="status" data-testid="save-state">
          {saveError
            ? t('emr.saveFailed', { reason: saveError })
            : saveNote.isPending || saveRx.isPending
              ? t('common.saving')
              : savedAt
                ? t('emr.savedAt', { time: formatTime(savedAt) })
                : null}
        </p>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canSign && (!noteSigned || (!rxSigned && !rxReadOnly)) && (
            <Button type="button" className="min-h-11" disabled={busy} onClick={() => void signAndPrint()}>
              <FileSignature aria-hidden />
              {t('emr.sign.action')}
              <kbd className="ml-1 rounded bg-primary-foreground/20 px-1 text-xs">Ctrl+Enter</kbd>
            </Button>
          )}
          {rxSigned && prescription && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => void print(prescription.id)}
            >
              <Printer aria-hidden />
              {t('emr.print.again')}
            </Button>
          )}
          <label className="flex items-center gap-1 text-sm">
            {t('emr.print.paper')}
            <select
              className="h-11 rounded-md border bg-transparent px-2"
              value={paper}
              onChange={(e) => {
                const size = e.target.value === 'A4' ? 'A4' : 'A5';
                setPaper(size);
                if (user) savePaper(user.id, size);
              }}
            >
              <option value="A5">A5</option>
              <option value="A4">A4</option>
            </select>
          </label>
          {visit.status === 'IN_CONSULT' && canConsult && (
            <>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={busy}
                onClick={() => askFinish(false)}
              >
                <CheckCircle2 aria-hidden />
                {t('opd.queue.complete')}
              </Button>
              {canCall && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => askFinish(true)}
                >
                  <SkipForward aria-hidden />
                  {t('emr.completeNext')}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {noShow && <p className="rounded-md border bg-muted p-3 text-sm">{t('emr.noShow')}</p>}

      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <div className="space-y-4">
          <VitalsCard visitId={visitId} vitals={summary.vitals} open={!noShow} onRecorded={reload} />
          <PastVisits
            patientId={visit.patient.id}
            visitId={visitId}
            canRepeat={!rxReadOnly}
            onRepeat={repeatRx}
          />
        </div>
        <div className="space-y-6">
          <NoteSection form={form} readOnly={noteReadOnly} />
          {noteSigned && note && (
            <section aria-labelledby="addenda-title" className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm text-muted-foreground">
                  {t('emr.signedBy', {
                    name: note.signedBy?.name ?? '',
                    at: note.signedAt ? formatDateTime(note.signedAt) : '',
                  })}
                </p>
                {canSign && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-9"
                    onClick={() => setAddendum(true)}
                  >
                    {t('emr.addendum.add')}
                  </Button>
                )}
              </div>
              {note.addenda.length > 0 && (
                <>
                  <h2 id="addenda-title" className="font-semibold">
                    {t('emr.addendum.list')}
                  </h2>
                  <ul className="space-y-2 text-sm">
                    {note.addenda.map((a) => (
                      <li key={a.id} className="rounded-md border p-2">
                        <p className="whitespace-pre-wrap">{a.text}</p>
                        <p className="text-xs text-muted-foreground">
                          {t('emr.addendum.by', {
                            name: a.author.name,
                            at: formatDateTime(a.at),
                            reason: a.reason,
                          })}
                        </p>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
          <RxGrid
            form={form}
            readOnly={rxReadOnly}
            warnings={warnings}
            warnedLines={warnedLines}
            onLinesAdded={() => {
              dirty.current = true;
              void save();
            }}
          />
          {rxSigned && prescription?.rxNo && (
            <p className="text-sm text-muted-foreground">{t('emr.rxNo', { no: prescription.rxNo })}</p>
          )}
          <LabTestsSection patientId={visit.patient.id} visitId={visitId} canOrder={canOrderLab && !noShow} />
        </div>
      </div>

      <ConfirmDialog
        open={confirmWarnings}
        onOpenChange={setConfirmWarnings}
        title={t('emr.sign.warningsTitle')}
        description={
          <span className="block space-y-1">
            {warnings.map((w, i) => (
              <span key={i} className="block">
                {t(`emr.rx.warning.${w.type}`, { lines: w.lineNos.join(', '), alert: w.alertText ?? '' })}
              </span>
            ))}
          </span>
        }
        confirmLabel={t('emr.sign.anyway')}
        pending={busy}
        onConfirm={() => void sign()}
      />
      <ConfirmDialog
        open={confirmComplete !== null}
        onOpenChange={(o) => !o && setConfirmComplete(null)}
        title={t('emr.unsignedTitle')}
        description={t('emr.unsignedDescription')}
        confirmLabel={confirmComplete === 'next' ? t('emr.completeNext') : t('opd.queue.complete')}
        pending={busy}
        onConfirm={() => void finish(confirmComplete === 'next')}
      />
      <AddendumDialog visitId={visitId} open={addendum} onOpenChange={setAddendum} onAdded={reload} />
    </div>
  );
}
