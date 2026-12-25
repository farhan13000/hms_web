import { useQueryClient } from '@tanstack/react-query';
import { FileWarning, Hand, LogOut, MoveRight } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import {
  addErNote,
  addErTreatment,
  takeErVisit,
  updateErVisit,
  useGetErVisit,
  useListErBays,
} from '@/api/generated/er/er';
import type { ErCreateTreatmentKind, ErVisit } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { usePermission } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { LabTestsSection } from '@/features/lab/DoctorLab';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime, formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ActivateCodeButton } from './ActivateCode';
import { DispositionDialog } from './DispositionDialog';
import { ErTabs } from './ErTabs';
import { MlcForm } from './MlcPages';
import { TriagePanel } from './TriagePanel';
import { clock, erErrorText, esiClass, invalidateEr, num, TREATMENT_KINDS, VISIT_TONE } from './utils';

/**
 * The ER patient workspace: who and where (ESI, bay, time in the ER, MLC), what to do next (take the patient, move
 * bay, disposition, code), and tabs for triage, notes, treatments, lab and the MLC record. A new visit opens on
 * triage (?triage=1 from registration).
 */
export function VisitPage() {
  const { id = '' } = useParams();
  const visit = useGetErVisit(id);
  if (visit.isError) return <ErrorState error={visit.error} onRetry={() => void visit.refetch()} />;
  if (!visit.data) return <Skeleton className="h-64 w-full" />;
  return (
    <>
      <ErTabs />
      <VisitView visit={visit.data} key={visit.data.id} />
    </>
  );
}

function VisitView({ visit }: { visit: ErVisit }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const canTriage = usePermission('er.triage');
  const canTreat = usePermission('er.treat');
  const canOrderLab = usePermission('lab.order');
  const closed = visit.status === 'CLOSED';
  const [tab, setTab] = useState(
    params.get('triage') === '1' || visit.triages.length === 0 ? 'triage' : 'notes',
  );
  const [retriage, setRetriage] = useState(params.get('triage') === '1' || visit.triages.length === 0);
  const [disposing, setDisposing] = useState(false);
  const [busy, setBusy] = useState(false);

  const act = (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    fn()
      .then(() => {
        toast.success(done);
        return invalidateEr(queryClient);
      })
      .catch((e: unknown) => toast.error(erErrorText(t, e)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-4">
        <div className="flex items-start gap-3">
          <span
            className={cn(
              'flex size-14 shrink-0 items-center justify-center rounded-lg text-2xl font-bold',
              esiClass(visit.esi),
            )}
            aria-label={visit.esi ? `ESI ${visit.esi}` : t('er.board.notTriaged')}
          >
            {visit.esi ?? '—'}
          </span>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold">
              {visit.patient.fullName}
              {visit.mlc && (
                <span className="ml-2 rounded bg-slate-800 px-1.5 align-middle text-sm font-bold text-white">
                  MLC
                </span>
              )}
            </h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-mono">{visit.visitNo}</span> ·{' '}
              <span className="font-mono">{visit.patient.uhid}</span>
              {visit.patient.ageYears !== null &&
                ` · ${t('er.visit.ageSex', { age: visit.patient.ageYears, sex: t(`patients.genderShort.${visit.patient.gender}`, { defaultValue: visit.patient.gender }) })}`}
            </p>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <StatusBadge tone={VISIT_TONE[visit.status] ?? 'neutral'}>
                {t(`er.status.${visit.status}`)}
              </StatusBadge>
              <span>{t('er.visit.bay', { bay: visit.bay?.code ?? '—' })}</span>
              <span>{t('er.visit.inEr', { time: clock(visit.minutesInEr) })}</span>
              <span>{t('er.visit.doctor', { name: visit.doctor?.name ?? '—' })}</span>
              {visit.nextTriageAt && !closed && (
                <span>{t('er.visit.nextTriage', { time: formatTime(visit.nextTriageAt) })}</span>
              )}
            </p>
            <p className="text-sm">{visit.complaint}</p>
            {visit.patient.isUnknown && <p className="text-sm text-amber-800">{t('er.visit.unknownHint')}</p>}
          </div>
        </div>
        {!closed && (
          <div className="flex flex-wrap gap-2">
            {!visit.doctor && (
              <Can permission="er.disposition">
                <Button
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => act(() => takeErVisit(visit.id), t('er.visit.taken'))}
                >
                  <Hand aria-hidden />
                  {t('er.visit.take')}
                </Button>
              </Can>
            )}
            <MoveBay visit={visit} />
            {!visit.mlc && (canTriage || canTreat) && (
              <Button
                variant="outline"
                className="min-h-11"
                disabled={busy}
                onClick={() => act(() => updateErVisit(visit.id, { mlc: true }), t('er.visit.mlcMarked'))}
              >
                <FileWarning aria-hidden />
                {t('er.visit.markMlc')}
              </Button>
            )}
            {visit.status !== 'BOARDING' && (
              <Can permission="er.disposition">
                <Button variant="outline" className="min-h-11" onClick={() => setDisposing(true)}>
                  <LogOut aria-hidden />
                  {t('er.visit.dispose')}
                </Button>
              </Can>
            )}
            <ActivateCodeButton
              visit={{ id: visit.id, patientId: visit.patient.id, location: visit.bay?.code ?? 'ER' }}
            />
          </div>
        )}
      </header>

      {visit.disposition && (
        <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm" data-testid="disposition">
          {t('er.visit.disposed', {
            type: t(`er.disposition.${visit.disposition}`),
            at: visit.dispositionAt ? formatDateTime(visit.dispositionAt) : '',
            by: visit.dispositionBy?.name ?? '',
          })}
          {visit.admissionId && (
            <>
              {' · '}
              <Link to={`/ipd/admissions/${visit.admissionId}`} className="underline">
                {t('er.visit.openAdmission')}
              </Link>
            </>
          )}
        </p>
      )}

      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v);
          if (params.get('triage')) setParams({}, { replace: true });
        }}
      >
        <TabsList className="flex-wrap">
          {(['triage', 'notes', 'treatments', 'lab', 'mlc'] as const).map((k) => (
            <TabsTrigger key={k} value={k} className="min-h-11">
              {t(`er.visit.tabs.${k}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="triage" className="space-y-4 pt-2">
          {canTriage &&
            !closed &&
            (retriage ? (
              <TriagePanel visit={visit} onDone={() => setRetriage(false)} />
            ) : (
              <Button variant="outline" className="min-h-11" onClick={() => setRetriage(true)}>
                {t('er.visit.retriage')}
              </Button>
            ))}
          <TriageHistory visit={visit} />
        </TabsContent>
        <TabsContent value="notes" className="pt-2">
          <Notes visit={visit} closed={closed} />
        </TabsContent>
        <TabsContent value="treatments" className="pt-2">
          <Treatments visit={visit} closed={closed} />
        </TabsContent>
        <TabsContent value="lab" className="pt-2">
          <LabTestsSection patientId={visit.patient.id} canOrder={canOrderLab && !closed} />
        </TabsContent>
        <TabsContent value="mlc" className="pt-2">
          <MlcTab visit={visit} />
        </TabsContent>
      </Tabs>
      {disposing && <DispositionDialog visit={visit} onClose={() => setDisposing(false)} />}
    </div>
  );
}

function MoveBay({ visit }: { visit: ErVisit }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const canTriage = usePermission('er.triage');
  const canTreat = usePermission('er.treat');
  const canMove = canTriage || canTreat;
  const bays = useListErBays({ includeInactive: 'false' }, { query: { enabled: canMove } });
  const [busy, setBusy] = useState(false);
  if (!canMove) return null;
  const free = (bays.data ?? []).filter((b) => !b.occupiedBy || b.occupiedBy.visitId === visit.id);
  return (
    <div className="flex items-center gap-1">
      <label htmlFor={`${id}-bay`} className="sr-only">
        {t('er.visit.moveBay')}
      </label>
      <MoveRight className="size-4 text-muted-foreground" aria-hidden />
      <NativeSelect
        id={`${id}-bay`}
        className="w-44"
        disabled={busy}
        value={visit.bay?.id ?? ''}
        emptyLabel={t('er.triage.noBay')}
        options={free.map((b) => [b.id, `${b.code} · ${t(`er.zone.${b.zone}`)}`])}
        onChange={(e) => {
          setBusy(true);
          updateErVisit(visit.id, { bayId: e.target.value || null })
            .then(() => {
              toast.success(t('er.visit.bayMoved'));
              return invalidateEr(queryClient);
            })
            .catch((err: unknown) => toast.error(erErrorText(t, err)))
            .finally(() => setBusy(false));
        }}
      />
    </div>
  );
}

function TriageHistory({ visit }: { visit: ErVisit }) {
  const { t } = useTranslation();
  if (visit.triages.length === 0) return <p className="text-muted-foreground">{t('er.visit.noTriage')}</p>;
  return (
    <ol className="space-y-2" aria-label={t('er.visit.triageHistory')}>
      {[...visit.triages].reverse().map((tr) => {
        const vit = tr.vitals;
        const parts = [
          vit.sbp && vit.dbp ? `BP ${vit.sbp}/${vit.dbp}` : null,
          vit.hr ? `HR ${vit.hr}` : null,
          vit.rr ? `RR ${vit.rr}` : null,
          vit.spo2 ? `SpO₂ ${vit.spo2}%` : null,
          vit.tempC ? `${vit.tempC} °C` : null,
          tr.gcs ? `GCS ${tr.gcs}` : null,
        ].filter(Boolean);
        return (
          <li key={tr.id} className="flex gap-3 rounded-lg border p-3">
            <span
              className={cn(
                'flex size-10 shrink-0 items-center justify-center rounded-md font-bold',
                esiClass(tr.esiFinal),
              )}
            >
              {tr.esiFinal}
            </span>
            <div className="space-y-0.5 text-sm">
              <p className="font-medium">
                {t('er.visit.triageLine', { seq: tr.seq, at: formatDateTime(tr.at), by: tr.by.name })}
              </p>
              <p>{tr.complaint}</p>
              <p className="text-muted-foreground">{parts.length ? parts.join(' · ') : tr.noVitalsReason}</p>
              {tr.redFlags.length > 0 && (
                <p className="text-red-700">
                  {tr.redFlags.map((f) => t(`er.redFlag.${f}`, { defaultValue: f })).join(', ')}
                </p>
              )}
              {tr.overrideReason && (
                <p>{t('er.visit.override', { suggested: tr.esiSuggested, reason: tr.overrideReason })}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Notes({ visit, closed }: { visit: ErVisit; closed: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const can = usePermission('er.treat');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 2) return;
    setBusy(true);
    addErNote(visit.id, { text: text.trim() })
      .then(() => {
        setText('');
        return invalidateEr(queryClient);
      })
      .catch((err: unknown) => toast.error(erErrorText(t, err)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="space-y-3">
      {can && !closed && (
        <form onSubmit={save} className="space-y-2">
          <Field>
            <FieldLabel htmlFor={`${id}-note`}>{t('er.visit.addNote')}</FieldLabel>
            <Textarea id={`${id}-note`} rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Button type="submit" className="min-h-11" disabled={busy || text.trim().length < 2}>
            {t('er.visit.saveNote')}
          </Button>
        </form>
      )}
      {visit.notes.length === 0 ? (
        <p className="text-muted-foreground">{t('er.visit.noNotes')}</p>
      ) : (
        <ul className="space-y-2" aria-label={t('er.visit.tabs.notes')}>
          {[...visit.notes].reverse().map((n) => (
            <li key={n.id} className="rounded-lg border p-3 text-sm">
              <p className="whitespace-pre-wrap">{n.text}</p>
              <p className="mt-1 text-muted-foreground">
                {n.by.name} · {formatDateTime(n.at)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Treatments({ visit, closed }: { visit: ErVisit; closed: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const can = usePermission('er.treat');
  const [v, setV] = useState({
    kind: 'DRUG' as ErCreateTreatmentKind,
    description: '',
    dose: '',
    route: '',
    serviceCode: '',
    qty: '1',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((x) => ({ ...x, [k]: e.target.value }));
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = num(v.qty);
    const need: Record<string, string> = {};
    if (v.description.trim().length < 2) need.description = t('er.treatment.errors.description');
    if (qty === undefined || qty <= 0) need.qty = t('er.treatment.errors.qty');
    setErrors(need);
    if (Object.keys(need).length) return;
    setBusy(true);
    addErTreatment(visit.id, {
      kind: v.kind,
      description: v.description.trim(),
      ...(v.dose.trim() ? { dose: v.dose.trim() } : {}),
      ...(v.route.trim() ? { route: v.route.trim() } : {}),
      ...(v.serviceCode.trim() ? { serviceCode: v.serviceCode.trim().toUpperCase() } : {}),
      qty,
    })
      .then(() => {
        toast.success(t('er.treatment.saved'));
        setV((x) => ({ ...x, description: '', dose: '', route: '', serviceCode: '', qty: '1' }));
        return invalidateEr(queryClient);
      })
      .catch((err: unknown) => {
        if (problemOf(err)?.code === 'SERVICE_NOT_FOUND') setErrors({ serviceCode: erErrorText(t, err) });
        else toast.error(erErrorText(t, err));
      })
      .finally(() => setBusy(false));
  };
  const field = (k: 'description' | 'dose' | 'route' | 'serviceCode' | 'qty', extra = {}) => (
    <Field data-invalid={!!errors[k]}>
      <FieldLabel htmlFor={`${id}-${k}`}>{t(`er.treatment.${k}`)}</FieldLabel>
      <Input
        id={`${id}-${k}`}
        className="h-11"
        value={v[k]}
        onChange={set(k)}
        aria-invalid={!!errors[k]}
        {...extra}
      />
      {errors[k] && <FieldError>{errors[k]}</FieldError>}
    </Field>
  );
  return (
    <div className="space-y-4">
      {can && !closed && (
        <form
          onSubmit={save}
          className="space-y-3 rounded-lg border p-4"
          noValidate
          aria-label={t('er.treatment.add')}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor={`${id}-kind`}>{t('er.treatment.kind')}</FieldLabel>
              <NativeSelect
                id={`${id}-kind`}
                value={v.kind}
                options={TREATMENT_KINDS.map((k) => [k, t(`er.treatmentKind.${k}`)])}
                onChange={set('kind')}
              />
            </Field>
            <div className="sm:col-span-2">{field('description')}</div>
            {field('dose')}
            {field('route')}
            {field('qty', { inputMode: 'decimal' })}
            <div className="sm:col-span-2">{field('serviceCode')}</div>
          </div>
          <p className="text-sm text-muted-foreground">{t('er.treatment.serviceHint')}</p>
          <Button type="submit" className="min-h-11" disabled={busy}>
            {busy ? t('common.saving') : t('er.treatment.add')}
          </Button>
        </form>
      )}
      {visit.treatments.length === 0 ? (
        <p className="text-muted-foreground">{t('er.treatment.none')}</p>
      ) : (
        <ul className="space-y-2" aria-label={t('er.visit.tabs.treatments')}>
          {[...visit.treatments].reverse().map((tr) => (
            <li key={tr.id} className="rounded-lg border p-3 text-sm">
              <p className="font-medium">
                {t(`er.treatmentKind.${tr.kind}`)} · {tr.description}
                {tr.dose ? ` · ${tr.dose}` : ''}
                {tr.route ? ` · ${tr.route}` : ''}
                {tr.qty !== 1 ? ` × ${tr.qty}` : ''}
              </p>
              <p className="text-muted-foreground">
                {tr.by.name} · {formatDateTime(tr.givenAt)}
                {tr.service ? ` · ${t('er.treatment.charged', { code: tr.service.code })}` : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MlcTab({ visit }: { visit: ErVisit }) {
  const { t } = useTranslation();
  const can = usePermission('er.mlc');
  const [starting, setStarting] = useState(false);
  if (!can) return <p className="text-muted-foreground">{t('er.mlc.noAccess')}</p>;
  if (visit.mlcRecord) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border p-4">
        <span className="font-mono text-lg font-semibold">{visit.mlcRecord.mlcNo}</span>
        <StatusBadge tone={visit.mlcRecord.signed ? 'success' : 'warning'}>
          {visit.mlcRecord.signed ? t('er.mlc.signed') : t('er.mlc.draft')}
        </StatusBadge>
        <Button asChild className="min-h-11">
          <Link to={`/er/mlc/${visit.mlcRecord.id}`}>{t('er.mlc.open')}</Link>
        </Button>
      </div>
    );
  }
  if (starting) return <MlcForm visit={visit} />;
  return (
    <div className="space-y-2 rounded-lg border p-4">
      <p className="font-medium text-emerald-800">{t('er.mlc.treatmentFirst')}</p>
      <p className="text-muted-foreground">{visit.mlc ? t('er.mlc.none') : t('er.mlc.notFlagged')}</p>
      <Button className="min-h-11" onClick={() => setStarting(true)}>
        {t('er.mlc.start')}
      </Button>
    </div>
  );
}
