import { BedDouble } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useListIpdWards } from '@/api/generated/ipd/ipd';
import type { OtCase, OtPacuInputAldrete } from '@/api/generated/model';
import { addOtPacuEntry, dischargeOtPacu, useGetOtCase, useListOtCases } from '@/api/generated/ot/ot';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/features/patients/fields';
import { cn } from '@/lib/utils';
import { OtTabs } from './OtTabs';
import { useOtAction } from './useOtAction';
import { ALDRETE_PARTS, aldreteTotal, hhmm, num, pacuReady, POLL_MS } from './utils';

/**
 * Recovery (PACU): every patient out of the OT and not yet sent on. Record Aldrete (5 parts, 0-2 each) and pain
 * (0-10) at intervals; the patient can leave for the ward or ICU only when the last score is ready (Aldrete >= 9,
 * pain <= 4), with an SBAR handover.
 */
export function PacuPage() {
  const { t } = useTranslation();
  const list = useListOtCases({ status: 'PACU', limit: 100 }, { query: { refetchInterval: POLL_MS } });
  const [openId, setOpenId] = useState<string | null>(null);
  const cases = list.data ?? [];
  const selected = openId ?? cases[0]?.id ?? null;
  return (
    <>
      <PageHeader title={t('ot.pacu.title')} description={t('ot.pacu.description')} />
      <OtTabs />
      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Skeleton className="h-64 w-full" />
      ) : cases.length === 0 ? (
        <EmptyState icon={BedDouble} title={t('ot.pacu.empty')} description={t('ot.pacu.emptyText')} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          <ul className="space-y-2" aria-label={t('ot.pacu.list')}>
            {cases.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(c.id)}
                  aria-current={selected === c.id || undefined}
                  className={cn(
                    'w-full rounded-lg border-2 p-3 text-left hover:bg-muted',
                    selected === c.id ? 'border-clinical' : 'border-input',
                  )}
                >
                  <span className="block font-semibold">{c.patient.fullName}</span>
                  <span className="block text-sm">{c.procedure.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {c.caseNo} · {c.ipNo}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {selected && <PacuCase id={selected} key={selected} />}
        </div>
      )}
    </>
  );
}

function PacuCase({ id }: { id: string }) {
  const { t } = useTranslation();
  const c = useGetOtCase(id, { query: { refetchInterval: POLL_MS } });
  if (c.isError) return <ErrorState error={c.error} onRetry={() => void c.refetch()} />;
  if (!c.data) return <Skeleton className="h-64 w-full" />;
  const entries = c.data.pacu.entries;
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border p-4">
        <div>
          <h2 className="text-xl font-semibold">{c.data.patient.fullName}</h2>
          <p className="text-sm text-muted-foreground">
            {c.data.procedure.name} · {c.data.caseNo} · {c.data.ipNo}
          </p>
        </div>
        <Button asChild variant="outline" className="min-h-11">
          <Link to={`/ot/cases/${c.data.id}`}>{t('ot.schedule.openCase')}</Link>
        </Button>
      </header>
      <section className="rounded-lg border p-4" aria-label={t('ot.pacu.scores')}>
        <h3 className="mb-2 font-semibold">{t('ot.pacu.scores')}</h3>
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('ot.pacu.noScores')}</p>
        ) : (
          <ol className="divide-y text-sm">
            {entries.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-4 py-1.5">
                <span className="font-mono tabular-nums">{hhmm(e.at)}</span>
                <span className={cn('font-medium', e.aldreteTotal >= 9 ? 'text-emerald-800' : 'text-amber-800')}>
                  {t('ot.pacu.aldreteN', { n: e.aldreteTotal })}
                </span>
                <span>{t('ot.pacu.painN', { n: e.pain })}</span>
                {e.note && <span className="text-muted-foreground">{e.note}</span>}
                <span className="text-muted-foreground">{e.by.name}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
      <div className="grid gap-4 xl:grid-cols-2">
        <ScoreForm c={c.data} />
        <DischargeForm c={c.data} />
      </div>
    </div>
  );
}

function ScoreForm({ c }: { c: OtCase }) {
  const { t } = useTranslation();
  const id = useId();
  const can = usePermission('ot.pacu');
  const { busy, run } = useOtAction();
  const [a, setA] = useState<Partial<OtPacuInputAldrete>>({});
  const [pain, setPain] = useState('');
  const [v, setV] = useState({ hr: '', sbp: '', dbp: '', spo2: '' });
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const total = aldreteTotal(a);
  if (!can || c.status !== 'PACU') return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = num(pain);
    if (total === null) return setError(t('ot.pacu.errors.aldrete'));
    if (p === undefined || p < 0 || p > 10) return setError(t('ot.pacu.errors.pain'));
    setError(null);
    const vitals = Object.fromEntries(
      (Object.keys(v) as (keyof typeof v)[]).flatMap((k) => (num(v[k]) === undefined ? [] : [[k, num(v[k])]])),
    );
    const ok = await run(
      () =>
        addOtPacuEntry(c.id, {
          aldrete: a as OtPacuInputAldrete,
          pain: Math.round(p),
          ...(Object.keys(vitals).length ? { vitals } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      t('ot.pacu.saved'),
    );
    if (ok) {
      setA({});
      setPain('');
      setV({ hr: '', sbp: '', dbp: '', spo2: '' });
      setNote('');
    }
  };

  return (
    <form onSubmit={(e) => void save(e)} className="space-y-3 rounded-lg border p-4" noValidate aria-label={t('ot.pacu.score')}>
      <h3 className="font-semibold">{t('ot.pacu.score')}</h3>
      {ALDRETE_PARTS.map((part) => (
        <fieldset key={part} className="flex flex-wrap items-center justify-between gap-2">
          <legend className="sr-only">{t(`ot.pacu.parts.${part}`)}</legend>
          <span aria-hidden className="font-medium">
            {t(`ot.pacu.parts.${part}`)}
          </span>
          <span className="flex gap-1">
            {([0, 1, 2] as const).map((n) => (
              <Button
                key={n}
                type="button"
                variant={a[part] === n ? 'default' : 'outline'}
                className="size-12 text-base"
                aria-pressed={a[part] === n}
                aria-label={t('ot.pacu.partScore', { part: t(`ot.pacu.parts.${part}`), n })}
                onClick={() => setA((x) => ({ ...x, [part]: n }))}
              >
                {n}
              </Button>
            ))}
          </span>
        </fieldset>
      ))}
      <p className="text-lg font-semibold" aria-live="polite">
        {total === null ? t('ot.pacu.totalPending') : t('ot.pacu.aldreteN', { n: total })}
      </p>
      <Field>
        <FieldLabel htmlFor={`${id}-pain`}>{t('ot.pacu.pain')}</FieldLabel>
        <Input id={`${id}-pain`} inputMode="numeric" className="h-11 w-24" value={pain} onChange={(e) => setPain(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        {(['hr', 'sbp', 'dbp', 'spo2'] as const).map((k) => (
          <Field key={k} className="w-24">
            <FieldLabel htmlFor={`${id}-${k}`}>{t(`ot.anaes.f.${k}`)}</FieldLabel>
            <Input
              id={`${id}-${k}`}
              inputMode="numeric"
              className="h-11"
              value={v[k]}
              onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))}
            />
          </Field>
        ))}
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-note`}>{t('ot.pacu.note')}</FieldLabel>
        <Input id={`${id}-note`} className="h-11" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="min-h-11" disabled={busy}>
        {busy ? t('common.saving') : t('ot.pacu.saveScore')}
      </Button>
    </form>
  );
}

function DischargeForm({ c }: { c: OtCase }) {
  const { t } = useTranslation();
  const id = useId();
  const can = usePermission('ot.pacu');
  const { busy, run } = useOtAction();
  const wards = useListIpdWards({}, { query: { enabled: can, staleTime: 60_000 } });
  const [destination, setDestination] = useState<'WARD' | 'ICU'>('WARD');
  const [icuWardId, setIcuWardId] = useState('');
  const [s, setS] = useState({ situation: '', background: '', assessment: '', recommendation: '' });
  const [error, setError] = useState<string | null>(null);
  const last = c.pacu.entries.at(-1) ?? null;
  const ready = pacuReady(last?.aldreteTotal ?? null, last?.pain ?? null);
  const icuWards = (wards.data?.items ?? []).filter((w) => w.isActive && ['ICU', 'NICU', 'HDU'].includes(w.type));
  if (!can || c.status !== 'PACU') return null;

  const discharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return setError(t('ot.pacu.notReady'));
    if (destination === 'ICU' && !icuWardId) return setError(t('ot.pacu.errors.icu'));
    if (s.situation.trim().length < 3) return setError(t('ot.pacu.errors.situation'));
    setError(null);
    const handover = Object.fromEntries(
      Object.entries(s)
        .map(([k, x]) => [k, x.trim()])
        .filter(([, x]) => x),
    ) as { situation: string };
    await run(
      () => dischargeOtPacu(c.id, { destination, ...(destination === 'ICU' ? { icuWardId } : {}), handover }),
      t('ot.pacu.discharged', { name: c.patient.fullName }),
    );
  };

  return (
    <form onSubmit={(e) => void discharge(e)} className="space-y-3 rounded-lg border p-4" noValidate aria-label={t('ot.pacu.discharge')}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{t('ot.pacu.discharge')}</h3>
        <StatusBadge tone={ready ? 'success' : 'warning'}>{ready ? t('ot.pacu.ready') : t('ot.pacu.notReadyShort')}</StatusBadge>
      </div>
      {!ready && <p className="text-sm text-amber-800">{t('ot.pacu.notReady')}</p>}
      <fieldset className="flex gap-2">
        <legend className="mb-1 text-sm font-medium">{t('ot.pacu.destination')}</legend>
        {(['WARD', 'ICU'] as const).map((d) => (
          <Button
            key={d}
            type="button"
            variant={destination === d ? 'default' : 'outline'}
            className="min-h-11"
            aria-pressed={destination === d}
            onClick={() => setDestination(d)}
          >
            {t(`ot.pacu.dest.${d}`)}
          </Button>
        ))}
      </fieldset>
      {destination === 'ICU' && (
        <Field>
          <FieldLabel htmlFor={`${id}-icu`}>{t('ot.pacu.icuWard')}</FieldLabel>
          <NativeSelect
            id={`${id}-icu`}
            value={icuWardId}
            emptyLabel="—"
            options={icuWards.map((w) => [w.id, `${w.code} · ${w.name}`])}
            onChange={(e) => setIcuWardId(e.target.value)}
          />
        </Field>
      )}
      {(['situation', 'background', 'assessment', 'recommendation'] as const).map((k) => (
        <Field key={k}>
          <FieldLabel htmlFor={`${id}-${k}`}>{t(`ot.pacu.sbar.${k}`)}</FieldLabel>
          <Textarea id={`${id}-${k}`} rows={2} value={s[k]} onChange={(e) => setS((x) => ({ ...x, [k]: e.target.value }))} />
        </Field>
      ))}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="min-h-11" disabled={busy || !ready}>
        {busy ? t('common.saving') : t('ot.pacu.sendOut')}
      </Button>
    </form>
  );
}
