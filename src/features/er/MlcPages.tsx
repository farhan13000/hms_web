import { useQueryClient } from '@tanstack/react-query';
import { FileWarning, PenLine, Plus, Printer, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { useReactToPrint } from 'react-to-print';
import { toast } from 'sonner';
import {
  addErMlcAddendum,
  addErMlcEvidence,
  createErMlc,
  signErMlc,
  updateErMlc,
  useGetErMlc,
  useListErMlc,
} from '@/api/generated/er/er';
import type { ErCreateMlc, ErMlc, ErVisit } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { useHospitalName } from '@/app/layout/hospital';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormSection, NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { ErTabs } from './ErTabs';
import { erErrorText, invalidateEr, MLC_NATURES, MLC_TYPES, nowLocal, POLICE_MODES } from './utils';

type Injury = { site: string; kind: string; sizeCm: string; note: string };
type MlcValues = {
  type: string;
  broughtName: string;
  broughtMobile: string;
  broughtRelation: string;
  goodSamaritan: boolean;
  incidentAt: string;
  incidentPlace: string;
  identificationMarks: string;
  nature: string;
  station: string;
  officer: string;
  intimatedAt: string;
  mode: string;
  injuries: Injury[];
};

/** A datetime-local value for an ISO time, or ''. */
const local = (iso: string | null | undefined) => (iso ? nowLocal(new Date(iso)) : '');
const isoOf = (v: string) => (v ? new Date(v).toISOString() : undefined);
const opt = (s: string) => (s.trim() ? s.trim() : null);
/** The API sends "brought by" and injuries as loose objects: read a text field safely. */
const str = (o: Record<string, unknown> | null | undefined, k: string): string => {
  const x = o?.[k];
  return typeof x === 'string' ? x : '';
};

function valuesOf(m?: ErMlc): MlcValues {
  return {
    type: m?.type ?? 'RTA',
    broughtName: str(m?.broughtBy, 'name'),
    broughtMobile: str(m?.broughtBy, 'mobile'),
    broughtRelation: str(m?.broughtBy, 'relation'),
    goodSamaritan: m?.broughtBy?.goodSamaritan === true,
    incidentAt: local(m?.incidentAt),
    incidentPlace: m?.incidentPlace ?? '',
    identificationMarks: m?.identificationMarks ?? '',
    nature: m?.nature ?? '',
    station: m?.police?.station ?? '',
    officer: m?.police?.officer ?? '',
    intimatedAt: local(m?.police?.intimatedAt) || nowLocal(),
    mode: m?.police?.mode ?? 'PHONE',
    injuries: (m?.injuries ?? []).map((i) => ({
      site: str(i, 'site'),
      kind: str(i, 'kind'),
      sizeCm: str(i, 'sizeCm'),
      note: str(i, 'note'),
    })),
  };
}

/** The request body (create and update share it); empty injury rows are dropped. */
type MlcBody = Omit<ErCreateMlc, 'police'> & { police: NonNullable<ErCreateMlc['police']> };
function mlcBody(v: MlcValues): MlcBody {
  return {
    type: v.type as ErCreateMlc['type'],
    broughtBy: {
      name: opt(v.broughtName),
      mobile: opt(v.broughtMobile),
      relation: opt(v.broughtRelation),
      goodSamaritan: v.goodSamaritan,
    },
    incidentAt: isoOf(v.incidentAt) ?? null,
    incidentPlace: opt(v.incidentPlace),
    identificationMarks: opt(v.identificationMarks),
    nature: (v.nature || null) as ErCreateMlc['nature'],
    police: {
      station: opt(v.station),
      officer: opt(v.officer),
      ...(isoOf(v.intimatedAt) ? { intimatedAt: isoOf(v.intimatedAt) } : {}),
      mode: v.mode as NonNullable<ErCreateMlc['police']>['mode'],
    },
    injuries: v.injuries
      .filter((i) => i.site.trim() && i.kind.trim())
      .map((i) => ({
        site: i.site.trim(),
        kind: i.kind.trim(),
        sizeCm: opt(i.sizeCm),
        note: opt(i.note),
      })),
  };
}

/** /er/mlc: the MLC register, newest first. */
export function MlcListPage() {
  const { t } = useTranslation();
  const list = useListErMlc();
  return (
    <>
      <PageHeader title={t('er.mlc.listTitle')} description={t('er.mlc.listText')} />
      <ErTabs />
      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Skeleton className="h-40 w-full" />
      ) : list.data.length === 0 ? (
        <EmptyState icon={FileWarning} title={t('er.mlc.emptyTitle')} description={t('er.mlc.emptyText')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm" aria-label={t('er.mlc.listTitle')}>
            <thead className="bg-muted/60 text-left">
              <tr>
                {(['mlcNo', 'patient', 'type', 'police', 'status', 'created'] as const).map((c) => (
                  <th key={c} className="px-3 py-2 font-medium">
                    {t(`er.mlc.cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.data.map((m) => (
                <tr key={m.id} className="border-t">
                  <td className="px-3 py-2 font-mono">
                    <Link to={`/er/mlc/${m.id}`} className="underline-offset-2 hover:underline">
                      {m.mlcNo}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    {m.patient.fullName} <span className="text-muted-foreground">· {m.visitNo}</span>
                  </td>
                  <td className="px-3 py-2">{t(`er.mlcType.${m.type}`)}</td>
                  <td className="px-3 py-2">
                    {m.policeStation} · {formatDateTime(m.intimatedAt)}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge tone={m.signed ? 'success' : 'warning'}>
                      {m.signed ? t('er.mlc.signed') : t('er.mlc.draft')}
                    </StatusBadge>
                  </td>
                  <td className="px-3 py-2">{formatDateTime(m.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** /er/mlc/:id: edit the draft, sign it (locked after), then addenda and the evidence chain; print an A4 copy. */
export function MlcPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const mlc = useGetErMlc(id);
  const printRef = useRef<HTMLDivElement>(null);
  const print = useReactToPrint({
    contentRef: printRef,
    pageStyle: '@page { size: A4; margin: 15mm; }',
    documentTitle: mlc.data ? mlc.data.mlcNo : 'MLC',
  });
  if (mlc.isError) return <ErrorState error={mlc.error} onRetry={() => void mlc.refetch()} />;
  if (!mlc.data) return <Skeleton className="h-64 w-full" />;
  const m = mlc.data;
  return (
    <>
      <PageHeader
        title={t('er.mlc.title', { no: m.mlcNo })}
        description={`${m.patient.fullName} · ${m.visitNo}`}
        actions={
          <Button variant="outline" className="min-h-11" onClick={() => print()}>
            <Printer aria-hidden />
            {t('er.mlc.print')}
          </Button>
        }
      />
      <ErTabs />
      <p className="mb-4 rounded-md bg-emerald-50 px-3 py-2 font-medium text-emerald-900">
        {t('er.mlc.treatmentFirst')}
      </p>
      {m.signedAt ? <SignedMlc mlc={m} /> : <MlcForm mlc={m} key={m.version} />}
      <div className="hidden">
        <div ref={printRef} data-testid="print-mlc">
          <MlcPrint mlc={m} />
        </div>
      </div>
    </>
  );
}

/**
 * The MLC form: create for an ER visit (`visit`), or edit an unsigned record (`mlc`, with its version: a stale save
 * comes back 409 VERSION_CONFLICT). Police station and intimation time are required; signing needs one injury.
 */
export function MlcForm({ visit, mlc }: { visit?: ErVisit; mlc?: ErMlc }) {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [v, setV] = useState<MlcValues>(() => valuesOf(mlc));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signing, setSigning] = useState(false);
  const set = (k: keyof MlcValues) => (e: { target: { value: string } }) =>
    setV((x) => ({ ...x, [k]: e.target.value }));
  const setInjury = (i: number, k: keyof Injury) => (e: { target: { value: string } }) =>
    setV((x) => ({
      ...x,
      injuries: x.injuries.map((r, j) => (j === i ? { ...r, [k]: e.target.value } : r)),
    }));

  const check = () => {
    const need: Record<string, string> = {};
    if (v.station.trim().length < 2) need.station = t('er.mlc.errors.station');
    if (!v.intimatedAt) need.intimatedAt = t('er.mlc.errors.intimatedAt');
    setErrors(need);
    return Object.keys(need).length === 0;
  };
  const fail = (err: unknown) => {
    const problem = problemOf(err);
    if (problem?.code === 'MLC_INTIMATION_MISSING') {
      setErrors({ station: t('er.mlc.errors.station'), intimatedAt: t('er.mlc.errors.intimatedAt') });
    } else if (problem?.errors?.length) {
      setErrors(
        Object.fromEntries(problem.errors.map((x) => [x.path.replace(/^body\.(police\.)?/, ''), x.message])),
      );
    }
    setError(erErrorText(t, err));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!check()) return;
    setBusy(true);
    setError(null);
    try {
      if (mlc) {
        await updateErMlc(mlc.id, { version: mlc.version, ...mlcBody(v) });
        toast.success(t('er.mlc.saved'));
      } else if (visit) {
        const created = await createErMlc(visit.id, mlcBody(v));
        toast.success(t('er.mlc.created', { no: created.mlcNo }));
        void navigate(`/er/mlc/${created.id}`);
      }
      await invalidateEr(queryClient);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const sign = async () => {
    if (!mlc) return;
    setBusy(true);
    setError(null);
    try {
      await signErMlc(mlc.id);
      toast.success(t('er.mlc.signedDone'));
      setSigning(false);
      await invalidateEr(queryClient);
    } catch (err) {
      setSigning(false);
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const text = (
    key: Exclude<keyof MlcValues, 'injuries' | 'goodSamaritan'>,
    label: string,
    inputType = 'text',
  ) => (
    <Field data-invalid={!!errors[key]}>
      <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
      <Input
        id={`${id}-${key}`}
        type={inputType}
        className="h-11"
        value={v[key]}
        onChange={set(key)}
        aria-invalid={!!errors[key]}
      />
      {errors[key] && <FieldError>{errors[key]}</FieldError>}
    </Field>
  );

  return (
    <form
      onSubmit={(e) => void save(e)}
      className="max-w-4xl space-y-4"
      noValidate
      aria-label={t('er.mlc.form')}
    >
      <FormSection title={t('er.mlc.details')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`${id}-type`}>{t('er.mlc.type')}</FieldLabel>
            <NativeSelect
              id={`${id}-type`}
              value={v.type}
              options={MLC_TYPES.map((x) => [x, t(`er.mlcType.${x}`)])}
              onChange={set('type')}
            />
          </Field>
          {text('incidentAt', t('er.mlc.incidentAt'), 'datetime-local')}
          {text('incidentPlace', t('er.mlc.incidentPlace'))}
          {text('identificationMarks', t('er.mlc.identificationMarks'))}
        </div>
      </FormSection>
      <FormSection title={t('er.mlc.broughtBy')}>
        <p className="text-sm text-muted-foreground">{t('er.mlc.broughtByHint')}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {text('broughtName', t('er.mlc.broughtName'))}
          {text('broughtMobile', t('er.mlc.broughtMobile'))}
          {text('broughtRelation', t('er.mlc.broughtRelation'))}
        </div>
        <label className="flex min-h-11 items-center gap-2">
          <Checkbox
            checked={v.goodSamaritan}
            onCheckedChange={(c) => setV((x) => ({ ...x, goodSamaritan: c === true }))}
          />
          {t('er.mlc.goodSamaritan')}
        </label>
      </FormSection>
      <FormSection title={t('er.mlc.injuries')}>
        {v.injuries.length === 0 && <p className="text-sm text-muted-foreground">{t('er.mlc.noInjuries')}</p>}
        {v.injuries.map((inj, i) => (
          <div
            key={i}
            className="grid items-end gap-2 sm:grid-cols-[2fr_2fr_1fr_2fr_auto]"
            data-testid={`injury-${i}`}
          >
            <Field>
              <FieldLabel htmlFor={`${id}-site-${i}`}>{t('er.mlc.site')}</FieldLabel>
              <Input
                id={`${id}-site-${i}`}
                className="h-11"
                value={inj.site}
                onChange={setInjury(i, 'site')}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-kind-${i}`}>{t('er.mlc.injuryKind')}</FieldLabel>
              <Input
                id={`${id}-kind-${i}`}
                className="h-11"
                value={inj.kind}
                onChange={setInjury(i, 'kind')}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-size-${i}`}>{t('er.mlc.size')}</FieldLabel>
              <Input
                id={`${id}-size-${i}`}
                className="h-11"
                value={inj.sizeCm}
                onChange={setInjury(i, 'sizeCm')}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-inote-${i}`}>{t('er.mlc.injuryNote')}</FieldLabel>
              <Input
                id={`${id}-inote-${i}`}
                className="h-11"
                value={inj.note}
                onChange={setInjury(i, 'note')}
              />
            </Field>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label={t('er.mlc.removeInjury')}
              onClick={() => setV((x) => ({ ...x, injuries: x.injuries.filter((_, j) => j !== i) }))}
            >
              <Trash2 aria-hidden />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() =>
            setV((x) => ({ ...x, injuries: [...x.injuries, { site: '', kind: '', sizeCm: '', note: '' }] }))
          }
        >
          <Plus aria-hidden />
          {t('er.mlc.addInjury')}
        </Button>
        <Field className="max-w-sm">
          <FieldLabel htmlFor={`${id}-nature`}>{t('er.mlc.nature')}</FieldLabel>
          <NativeSelect
            id={`${id}-nature`}
            value={v.nature}
            emptyLabel="—"
            options={MLC_NATURES.map((x) => [x, t(`er.mlcNature.${x}`)])}
            onChange={set('nature')}
          />
        </Field>
      </FormSection>
      <FormSection title={t('er.mlc.police')}>
        <div className="grid gap-3 sm:grid-cols-2">
          {text('station', t('er.mlc.station'))}
          {text('officer', t('er.mlc.officer'))}
          {text('intimatedAt', t('er.mlc.intimatedAt'), 'datetime-local')}
          <Field>
            <FieldLabel htmlFor={`${id}-mode`}>{t('er.mlc.mode')}</FieldLabel>
            <NativeSelect
              id={`${id}-mode`}
              value={v.mode}
              options={POLICE_MODES.map((x) => [x, t(`er.policeMode.${x}`)])}
              onChange={set('mode')}
            />
          </Field>
        </div>
      </FormSection>
      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" disabled={busy}>
          {busy ? t('common.saving') : mlc ? t('er.mlc.saveDraft') : t('er.mlc.register')}
        </Button>
        {mlc && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={busy}
            onClick={() => setSigning(true)}
          >
            <PenLine aria-hidden />
            {t('er.mlc.sign')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={signing}
        onOpenChange={setSigning}
        title={t('er.mlc.signTitle')}
        description={t('er.mlc.signText')}
        confirmLabel={t('er.mlc.sign')}
        pending={busy}
        onConfirm={() => void sign()}
      />
    </form>
  );
}

function SignedMlc({ mlc: m }: { mlc: ErMlc }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [addendum, setAddendum] = useState('');
  const [ev, setEv] = useState({ item: '', sealedBy: '', handedTo: '' });
  const [busy, setBusy] = useState(false);
  const run = (fn: () => Promise<unknown>, done: () => void) => {
    setBusy(true);
    fn()
      .then(() => {
        done();
        toast.success(t('er.mlc.saved'));
        return invalidateEr(queryClient);
      })
      .catch((e: unknown) => toast.error(erErrorText(t, e)))
      .finally(() => setBusy(false));
  };
  const evOk = ev.item.trim().length >= 2 && ev.sealedBy.trim().length >= 2 && ev.handedTo.trim().length >= 2;
  return (
    <div className="max-w-4xl space-y-4">
      <p className="text-sm">
        <StatusBadge tone="success">{t('er.mlc.signed')}</StatusBadge>{' '}
        {t('er.mlc.signedBy', {
          name: m.signedBy?.name ?? '',
          at: m.signedAt ? formatDateTime(m.signedAt) : '',
        })}
      </p>
      <MlcSummary mlc={m} />
      <FormSection title={t('er.mlc.addenda')}>
        {m.addenda.map((a) => (
          <p key={a.id} className="text-sm">
            {a.text}{' '}
            <span className="text-muted-foreground">
              · {a.by.name} · {formatDateTime(a.at)}
            </span>
          </p>
        ))}
        <Field>
          <FieldLabel htmlFor={`${id}-add`}>{t('er.mlc.addAddendum')}</FieldLabel>
          <Textarea
            id={`${id}-add`}
            rows={2}
            value={addendum}
            onChange={(e) => setAddendum(e.target.value)}
          />
        </Field>
        <Button
          className="min-h-11"
          disabled={busy || addendum.trim().length < 3}
          onClick={() =>
            run(
              () => addErMlcAddendum(m.id, { text: addendum.trim() }),
              () => setAddendum(''),
            )
          }
        >
          {t('er.mlc.saveAddendum')}
        </Button>
      </FormSection>
      <FormSection title={t('er.mlc.evidence')}>
        {m.evidence.map((e, i) => (
          <p key={i} className="text-sm">
            {t('er.mlc.evidenceLine', {
              item: e.item,
              sealedBy: e.sealedBy,
              handedTo: e.handedTo,
              at: formatDateTime(e.at),
            })}
          </p>
        ))}
        <div className="grid gap-3 sm:grid-cols-3">
          {(['item', 'sealedBy', 'handedTo'] as const).map((k) => (
            <Field key={k}>
              <FieldLabel htmlFor={`${id}-ev-${k}`}>{t(`er.mlc.ev.${k}`)}</FieldLabel>
              <Input
                id={`${id}-ev-${k}`}
                className="h-11"
                value={ev[k]}
                onChange={(e) => setEv((x) => ({ ...x, [k]: e.target.value }))}
              />
            </Field>
          ))}
        </div>
        <Button
          className="min-h-11"
          disabled={busy || !evOk}
          onClick={() =>
            run(
              () =>
                addErMlcEvidence(m.id, {
                  item: ev.item.trim(),
                  sealedBy: ev.sealedBy.trim(),
                  handedTo: ev.handedTo.trim(),
                }),
              () => setEv({ item: '', sealedBy: '', handedTo: '' }),
            )
          }
        >
          {t('er.mlc.addEvidence')}
        </Button>
      </FormSection>
    </div>
  );
}

function MlcSummary({ mlc: m }: { mlc: ErMlc }) {
  const { t } = useTranslation();
  const row = (label: string, value: React.ReactNode) => (
    <tr>
      <td className="py-1 pr-4 align-top text-muted-foreground print:text-gray-600">{label}</td>
      <td className="py-1">{value || '—'}</td>
    </tr>
  );
  const brought = m.broughtBy;
  return (
    <table className="w-full text-sm">
      <tbody>
        {row(t('er.mlc.type'), t(`er.mlcType.${m.type}`))}
        {row(t('er.mlc.incidentAt'), m.incidentAt ? formatDateTime(m.incidentAt) : '')}
        {row(t('er.mlc.incidentPlace'), m.incidentPlace)}
        {row(t('er.mlc.identificationMarks'), m.identificationMarks)}
        {row(
          t('er.mlc.broughtBy'),
          [
            str(brought, 'name'),
            str(brought, 'relation'),
            str(brought, 'mobile'),
            brought?.goodSamaritan === true ? t('er.mlc.goodSamaritan') : '',
          ]
            .filter(Boolean)
            .join(' · '),
        )}
        {row(
          t('er.mlc.injuries'),
          <ul>
            {m.injuries.map((i, n) => (
              <li key={n}>
                {str(i, 'kind')}
                {str(i, 'sizeCm') ? ` ${str(i, 'sizeCm')} cm` : ''}, {str(i, 'site')}
                {str(i, 'note') ? ` (${str(i, 'note')})` : ''}
              </li>
            ))}
          </ul>,
        )}
        {row(t('er.mlc.nature'), m.nature ? t(`er.mlcNature.${m.nature}`) : '')}
        {row(
          t('er.mlc.police'),
          m.police
            ? [
                m.police.station,
                m.police.officer,
                m.police.intimatedAt ? formatDateTime(m.police.intimatedAt) : null,
                m.police.mode ? t(`er.policeMode.${m.police.mode}`) : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : '',
        )}
      </tbody>
    </table>
  );
}

/** The A4 MLC copy (exact state formats to be confirmed with the legal team: spec W3 note 5). */
function MlcPrint({ mlc: m }: { mlc: ErMlc }) {
  const { t } = useTranslation();
  const hospital = useHospitalName() ?? t('app.fullName');
  return (
    <div className="space-y-4 text-[12px] text-black">
      <div className="text-center">
        <p className="text-base font-bold">{hospital}</p>
        <p className="tracking-wide uppercase">{t('er.mlc.printHeading')}</p>
      </div>
      <div className="flex justify-between">
        <p className="font-mono text-lg font-bold">{m.mlcNo}</p>
        <p>{formatDateTime(m.createdAt)}</p>
      </div>
      <p>
        {t('er.mlc.printPatient', {
          name: m.patient.fullName,
          uhid: m.patient.uhid,
          visit: m.visitNo,
        })}
      </p>
      <MlcSummary mlc={m} />
      {m.addenda.length > 0 && (
        <div>
          <p className="font-semibold">{t('er.mlc.addenda')}</p>
          {m.addenda.map((a) => (
            <p key={a.id}>
              {formatDateTime(a.at)} · {a.by.name}: {a.text}
            </p>
          ))}
        </div>
      )}
      <div className="flex justify-between pt-10">
        <span>{t('er.mlc.printSign', { name: m.signedBy?.name ?? m.createdBy.name })}</span>
        <span>{m.signedAt ? formatDateTime(m.signedAt) : t('er.mlc.draft')}</span>
      </div>
    </div>
  );
}
