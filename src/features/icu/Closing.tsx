import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addIcuFamilyUpdate, transferOutOfIcu } from '@/api/generated/icu/icu';
import { useListIpdWards } from '@/api/generated/ipd/ipd';
import type { IcuStay } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { usePermissions } from '@/auth/usePermission';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useIcuAction } from './useIcuAction';
import { OUTCOMES } from './utils';

/** BR-18 family updates: the doctor writes a plain update; it is texted only to the patient's registered mobile. */
export function FamilyPanel({ stay }: { stay: IcuStay }) {
  const { t } = useTranslation();
  const id = useId();
  const has = usePermissions();
  const canWrite = has('icu.family') && !stay.closedAt;
  const [text, setText] = useState('');
  const [send, setSend] = useState(true);
  const [error, setError] = useState('');
  const { busy, run } = useIcuAction();
  const submit = async () => {
    if (text.trim().length < 5) return setError(t('icu.family.errors.short'));
    setError('');
    if (await run(() => addIcuFamilyUpdate(stay.id, { text: text.trim(), send }), t('icu.family.saved'))) setText('');
  };
  return (
    <section className="space-y-3" aria-label={t('icu.family.title')}>
      {canWrite && (
        <div className="space-y-2 rounded-lg border p-3">
          <Field>
            <FieldLabel htmlFor={`${id}-t`}>{t('icu.family.text')}</FieldLabel>
            <Textarea id={`${id}-t`} rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="flex min-h-11 items-center gap-2">
            <Checkbox id={`${id}-s`} checked={send} onCheckedChange={(v) => setSend(v === true)} />
            <label htmlFor={`${id}-s`}>{t('icu.family.send')}</label>
          </div>
          {error && <FieldError>{error}</FieldError>}
          <Button className="min-h-11" disabled={busy} onClick={() => void submit()}>
            {t('icu.family.add')}
          </Button>
        </div>
      )}
      <ul className="space-y-2">
        {stay.familyUpdates.map((f) => (
          <li key={f.id} className="rounded-lg border p-3 text-sm">
            <p className="whitespace-pre-wrap">{f.text}</p>
            <p className="mt-1 text-muted-foreground">
              {f.by.name} · {formatDateTime(f.at)} · {f.sentTo ? t('icu.family.sentTo', { to: f.sentTo }) : t('icu.family.notSent')}
            </p>
          </li>
        ))}
        {stay.familyUpdates.length === 0 && <li className="text-sm text-muted-foreground">{t('icu.family.none')}</li>}
      </ul>
    </section>
  );
}

type Outcome = (typeof OUTCOMES)[number];
const SBAR = ['situation', 'background', 'assessment', 'recommendation'] as const;

/**
 * BR-17 transfer out: a step-down or transfer needs every criterion ticked and an SBAR handover (the API answers
 * TRANSFER_CRITERIA with the unmet ones, shown in red); death or LAMA need what happened. A step-down asks IPD for
 * the ward transfer; if IPD could not, its message is kept on the stay.
 */
export function TransferPanel({ stay }: { stay: IcuStay }) {
  const { t } = useTranslation();
  const id = useId();
  const has = usePermissions();
  const canWrite = has('icu.transfer') && !stay.closedAt;
  const wards = useListIpdWards({}, { query: { enabled: canWrite, staleTime: 60_000 } });
  const [outcome, setOutcome] = useState<Outcome>('STEP_DOWN');
  const [criteria, setCriteria] = useState<Record<string, boolean>>({});
  const [sbar, setSbar] = useState<Record<string, string>>({});
  const [toWardId, setToWardId] = useState('');
  const [reason, setReason] = useState('');
  const [unmet, setUnmet] = useState<string[]>([]);
  const [error, setError] = useState('');
  const { busy, run } = useIcuAction();
  const needsCriteria = outcome === 'STEP_DOWN' || outcome === 'TRANSFER';
  const stepDownWards = (wards.data?.items ?? []).filter((w) => w.isActive && !['ICU', 'NICU', 'HDU'].includes(w.type));

  if (stay.closedAt) {
    const info = stay.transferOut ?? {};
    return (
      <div className="space-y-2 rounded-lg border p-3 text-sm" data-testid="transfer-done">
        <p className="font-medium">
          {t('icu.stay.closed', { outcome: t(`icu.outcome.${stay.outcome ?? 'STEP_DOWN'}`), at: formatDateTime(stay.closedAt) })}
        </p>
        {typeof info.warning === 'string' && <p className="text-amber-800">{info.warning}</p>}
        {typeof info.transferId === 'string' && <p>{t('icu.transfer.requested')}</p>}
      </div>
    );
  }
  if (!canWrite) return <p className="text-sm text-muted-foreground">{t('icu.transfer.noAccess')}</p>;

  const submit = async () => {
    setError('');
    if (outcome === 'STEP_DOWN' && !toWardId) return setError(t('icu.transfer.errors.ward'));
    if (needsCriteria && (sbar.situation ?? '').trim().length < 3) return setError(t('icu.transfer.errors.handover'));
    if (!needsCriteria && reason.trim().length < 3) return setError(t('icu.transfer.errors.reason'));
    const handover = Object.fromEntries(
      SBAR.map((k) => [k, (sbar[k] ?? '').trim()]).filter(([, v]) => v),
    ) as { situation: string };
    await run(
      () =>
        transferOutOfIcu(stay.id, {
          outcome,
          criteria: needsCriteria ? criteria : {},
          ...(needsCriteria ? { handover } : {}),
          ...(outcome === 'STEP_DOWN' ? { toWardId } : {}),
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        }),
      t('icu.transfer.done'),
      (err) => {
        const p = problemOf(err);
        if (p?.code !== 'TRANSFER_CRITERIA') return false;
        setUnmet((p.errors ?? []).map((e) => e.path.replace(/^body\.criteria\./, '')));
        setError(t('icu.errors.TRANSFER_CRITERIA'));
        return true;
      },
    );
  };

  return (
    <section className="space-y-3 rounded-lg border p-3" aria-label={t('icu.transfer.title')}>
      <Field className="max-w-xs">
        <FieldLabel htmlFor={`${id}-o`}>{t('icu.transfer.outcome')}</FieldLabel>
        <NativeSelect
          id={`${id}-o`}
          value={outcome}
          options={OUTCOMES.map((o) => [o, t(`icu.outcome.${o}`)])}
          onChange={(e) => setOutcome(e.target.value as Outcome)}
        />
      </Field>
      {needsCriteria && (
        <>
          <fieldset className="space-y-1">
            <legend className="mb-1 font-medium">{t('icu.transfer.criteria')}</legend>
            {stay.transferCriteria.map((c) => (
              <div key={c.key} className="flex min-h-11 items-center gap-2">
                <Checkbox
                  id={`${id}-${c.key}`}
                  checked={!!criteria[c.key]}
                  onCheckedChange={(v) => setCriteria((s) => ({ ...s, [c.key]: v === true }))}
                />
                <label
                  htmlFor={`${id}-${c.key}`}
                  className={cn(unmet.includes(c.key) && !criteria[c.key] && 'font-semibold text-red-700')}
                >
                  {t(`icu.transfer.criterion.${c.key}`, { defaultValue: c.label })}
                </label>
              </div>
            ))}
          </fieldset>
          {outcome === 'STEP_DOWN' && (
            <Field className="max-w-sm">
              <FieldLabel htmlFor={`${id}-w`}>{t('icu.transfer.toWard')}</FieldLabel>
              <NativeSelect
                id={`${id}-w`}
                value={toWardId}
                emptyLabel={t('icu.transfer.chooseWard')}
                options={stepDownWards.map((w) => [w.id, w.name])}
                onChange={(e) => setToWardId(e.target.value)}
              />
            </Field>
          )}
          <div className="grid gap-2 md:grid-cols-2">
            {SBAR.map((k) => (
              <Field key={k}>
                <FieldLabel htmlFor={`${id}-${k}`}>{t(`icu.transfer.sbar.${k}`)}</FieldLabel>
                <Textarea
                  id={`${id}-${k}`}
                  rows={2}
                  maxLength={1000}
                  value={sbar[k] ?? ''}
                  onChange={(e) => setSbar((s) => ({ ...s, [k]: e.target.value }))}
                />
              </Field>
            ))}
          </div>
        </>
      )}
      <Field>
        <FieldLabel htmlFor={`${id}-r`}>{needsCriteria ? t('icu.transfer.note') : t('icu.transfer.reason')}</FieldLabel>
        <Textarea id={`${id}-r`} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {error && <FieldError>{error}</FieldError>}
      <Button className="min-h-11" disabled={busy} onClick={() => void submit()}>
        {t('icu.transfer.submit')}
      </Button>
    </section>
  );
}
