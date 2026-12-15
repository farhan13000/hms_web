import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  admitIpdPatient,
  cancelIpdAdmissionRequest,
  reserveIpdBed,
  useGetIpdBedBoard,
  useListIpdWards,
  useSuggestIpdBeds,
} from '@/api/generated/ipd/ipd';
import type { IpdAdmissionDetail, IpdAdmissionRequest, IpdAdmit } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { usePermission } from '@/auth/usePermission';
import { Money } from '@/components/hms/Money';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { cn } from '@/lib/utils';
import { fitsGenderRule, invalidateIpd, ipdErrorText } from './utils';

const PAYERS = ['CASH', 'TPA', 'SCHEME', 'CORPORATE'] as const;

/**
 * W3 admit & allocate: the request, the top bed suggestions (or any free bed by ward), then payer, EDD, diagnosis
 * and the deposit to ask for. Reserve holds the bed; Admit gives the IP number. If another desk took the bed first,
 * the API's suggestions are shown and the choice is cleared.
 */
export function AdmitPanel({
  request,
  initialBedId,
  onAdmitted,
  onClosed,
}: {
  request: IpdAdmissionRequest;
  initialBedId?: string;
  onAdmitted: (admission: IpdAdmissionDetail) => void;
  onClosed: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const canAdmit = usePermission('ipd.admit');
  const canRequest = usePermission('ipd.request.create');
  const canOverride = usePermission('ipd.gender.override');
  const suggestions = useSuggestIpdBeds(request.id);
  const wards = useListIpdWards({ includeInactive: 'false' });
  const [wardId, setWardId] = useState('');
  const free = useGetIpdBedBoard(
    { status: 'AVAILABLE', ...(wardId ? { wardId } : {}) },
    { query: { enabled: !!wardId } },
  );
  const [bedId, setBedId] = useState<string | null>(initialBedId ?? request.reservation?.bedId ?? null);
  const [payer, setPayer] = useState<(typeof PAYERS)[number]>('CASH');
  const [preauth, setPreauth] = useState('');
  const [edd, setEdd] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [deposit, setDeposit] = useState(request.deposit != null ? paiseToInput(request.deposit) : '');
  const [override, setOverride] = useState('');
  const [taken, setTaken] = useState<{ bedId: string; code: string }[] | null>(null);
  // codes of the beds the API offered after a "bed taken" answer, so the one picked is still named
  const [offered, setOffered] = useState<{ bedId: string; code: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const wardById = useMemo(() => new Map((wards.data?.items ?? []).map((w) => [w.id, w])), [wards.data]);
  // what we know about the chosen bed: from the suggestions, the free-bed list or the reservation
  const chosen = useMemo(() => {
    const s = suggestions.data?.items.find((i) => i.bed.id === bedId);
    if (s) return { id: s.bed.id, code: s.bed.code, wardId: s.ward.id, wardCode: s.ward.code };
    const f = free.data?.beds.find((b) => b.id === bedId);
    if (f) return { id: f.id, code: f.code, wardId: f.ward.id, wardCode: f.ward.code };
    const o = offered.find((x) => x.bedId === bedId);
    if (o) return { id: o.bedId, code: o.code, wardId: '', wardCode: '' };
    if (bedId && request.reservation?.bedId === bedId) {
      return { id: bedId, code: request.reservation.bedCode, wardId: '', wardCode: '' };
    }
    return bedId ? { id: bedId, code: '', wardId: '', wardCode: '' } : null;
  }, [bedId, suggestions.data, free.data, request.reservation, offered]);
  const rule = chosen?.wardId ? wardById.get(chosen.wardId)?.genderRule : undefined;
  const genderOk = fitsGenderRule(rule, request.patient);

  const pick = (next: string) => {
    setBedId(next);
    setTaken(null);
    setError(null);
  };

  const run = async (what: 'admit' | 'reserve') => {
    setError(null);
    setFieldError({});
    if (!bedId) return setError(t('ipd.admit.errors.bed'));
    const dep = deposit.trim() ? parseRupees(deposit) : undefined;
    if (dep === null) return setFieldError({ deposit: t('masters.errors.rupees') });
    if (what === 'admit' && !genderOk && override.trim().length < 3) {
      return setFieldError({ override: t('ipd.admit.errors.override') });
    }
    setBusy(true);
    try {
      if (what === 'reserve') {
        await reserveIpdBed(request.id, { bedId });
        toast.success(t('ipd.admit.reserved', { bed: chosen?.code ?? '' }));
        await invalidateIpd(queryClient);
      } else {
        const body: IpdAdmit = {
          requestId: request.id,
          bedId,
          payer,
          ...(preauth.trim() ? { preauthRef: preauth.trim() } : {}),
          ...(edd ? { expectedDischargeDate: edd } : {}),
          ...(diagnosis.trim() ? { provisionalDiagnosis: diagnosis.trim() } : {}),
          ...(dep != null ? { deposit: dep } : {}),
          ...(!genderOk ? { genderOverrideReason: override.trim() } : {}),
        };
        const admission = await admitIpdPatient(body);
        await invalidateIpd(queryClient);
        onAdmitted(admission);
      }
    } catch (err) {
      const problem = problemOf(err);
      if (problem?.code === 'BED_NOT_AVAILABLE') {
        setTaken(problem.suggestions ?? []);
        setOffered(problem.suggestions ?? []);
        setBedId(null);
        await invalidateIpd(queryClient);
      }
      setError(ipdErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (reason: string) => {
    setBusy(true);
    try {
      await cancelIpdAdmissionRequest(request.id, { reason });
      toast.success(t('ipd.admit.cancelled'));
      setCancelling(false);
      await invalidateIpd(queryClient);
      onClosed();
    } catch (err) {
      toast.error(ipdErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={t('ipd.admit.title')} className="space-y-4">
      <div className="rounded-lg border p-3">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 className="text-lg font-semibold">{request.patient.fullName}</h2>
          <span className="font-mono text-sm">{request.patient.uhid}</span>
          <span className="text-sm text-muted-foreground">
            {t('ipd.ageSex', { age: request.patient.ageYears ?? '—', sex: t(`patients.genderShort.${request.patient.gender}`) })}
          </span>
          <PriorityBadge priority={request.priority} />
        </div>
        <p className="text-sm">
          {request.doctor.name} · {request.department.name} · {t(`ipd.category.${request.bedCategory}`)}
          {request.needs.length > 0 && ` · ${request.needs.map((n) => t(`ipd.need.${n}`)).join(', ')}`}
        </p>
        {request.clinicalNote && <p className="text-sm text-muted-foreground">{request.clinicalNote}</p>}
        {(request.estimate != null || request.deposit != null) && (
          <p className="text-sm">
            {request.estimate != null && (
              <>
                {t('ipd.admit.estimate')}: <Money paise={request.estimate} />{' '}
              </>
            )}
            {request.deposit != null && (
              <>
                · {t('ipd.admit.depositToAsk')}: <Money paise={request.deposit} />
              </>
            )}
          </p>
        )}
        {request.reservation && (
          <p className="text-sm text-violet-800">
            {t('ipd.admit.heldBed', {
              bed: request.reservation.bedCode,
              time: formatDateTime(request.reservation.holdUntil),
            })}
          </p>
        )}
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t('ipd.admit.suggested')}</legend>
        {taken && (
          <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm text-amber-950">
            {t('ipd.admit.taken')}{' '}
            {taken.map((s) => (
              <Button key={s.bedId} variant="outline" size="sm" className="mr-1 min-h-11" onClick={() => pick(s.bedId)}>
                {s.code}
              </Button>
            ))}
          </p>
        )}
        {suggestions.data?.items.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('ipd.admit.noSuggestions')}</p>
        )}
        <ul className="grid gap-2 sm:grid-cols-2" aria-label={t('ipd.admit.suggested')}>
          {suggestions.data?.items.map((s) => (
            <li key={s.bed.id}>
              <button
                type="button"
                aria-pressed={bedId === s.bed.id}
                onClick={() => pick(s.bed.id)}
                className={cn(
                  'flex min-h-11 w-full flex-col rounded-md border p-2 text-left text-sm hover:bg-muted',
                  bedId === s.bed.id && 'border-primary ring-2 ring-primary/40',
                )}
              >
                <span className="font-semibold">
                  <span className="font-mono">{s.bed.code}</span> · {s.ward.code} {s.ward.name}
                </span>
                <span className="text-muted-foreground">
                  {t('ipd.admit.score', { score: s.score })}
                  {s.reasons.length > 0 && ` · ${s.reasons.join(', ')}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`${id}-ward`}>{t('ipd.admit.otherWard')}</FieldLabel>
            <NativeSelect
              id={`${id}-ward`}
              value={wardId}
              emptyLabel={t('ipd.admit.chooseWard')}
              onChange={(e) => setWardId(e.target.value)}
              options={(wards.data?.items ?? []).map((w) => [
                w.id,
                `${w.code} · ${w.name} (${t(`ipd.gender.${w.genderRule}`)})`,
              ])}
            />
          </Field>
          {wardId && (
            <Field>
              <FieldLabel htmlFor={`${id}-bed`}>{t('ipd.admit.freeBed')}</FieldLabel>
              <NativeSelect
                id={`${id}-bed`}
                value={free.data?.beds.some((b) => b.id === bedId) ? (bedId ?? '') : ''}
                emptyLabel={free.data?.beds.length ? t('ipd.admit.chooseBed') : t('ipd.admit.noFreeBed')}
                onChange={(e) => e.target.value && pick(e.target.value)}
                options={(free.data?.beds ?? []).map((b) => [b.id, `${b.code} · ${t(`ipd.category.${b.category}`)}`])}
              />
            </Field>
          )}
        </div>
      </fieldset>

      {chosen && (
        <p className="text-sm" data-testid="chosen-bed">
          {t('ipd.admit.chosen', { bed: chosen.code || '…' })}
          {!genderOk && <span className="ml-2 font-semibold text-red-700">{t('ipd.admit.genderMismatch')}</span>}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field>
          <FieldLabel htmlFor={`${id}-payer`}>{t('ipd.admit.payer')}</FieldLabel>
          <NativeSelect
            id={`${id}-payer`}
            value={payer}
            onChange={(e) => setPayer(e.target.value as typeof payer)}
            options={PAYERS.map((p) => [p, t(`ipd.payer.${p}`)])}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-preauth`}>{t('ipd.admit.preauth')}</FieldLabel>
          <Input id={`${id}-preauth`} className="h-11" value={preauth} onChange={(e) => setPreauth(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-edd`}>{t('ipd.admit.edd')}</FieldLabel>
          <Input id={`${id}-edd`} type="date" className="h-11" value={edd} onChange={(e) => setEdd(e.target.value)} />
        </Field>
        <Field data-invalid={!!fieldError.deposit}>
          <FieldLabel htmlFor={`${id}-deposit`}>{t('ipd.admit.depositToAsk')}</FieldLabel>
          <RupeeInput id={`${id}-deposit`} value={deposit} onChange={(e) => setDeposit(e.target.value)} />
          {fieldError.deposit && <FieldError>{fieldError.deposit}</FieldError>}
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-dx`}>{t('ipd.admit.diagnosis')}</FieldLabel>
        <Input id={`${id}-dx`} className="h-11" maxLength={300} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
      </Field>
      {chosen && !genderOk && (
        <Field data-invalid={!!fieldError.override}>
          <FieldLabel htmlFor={`${id}-override`}>{t('ipd.admit.overrideReason')}</FieldLabel>
          <Textarea
            id={`${id}-override`}
            rows={2}
            value={override}
            disabled={!canOverride}
            onChange={(e) => setOverride(e.target.value)}
          />
          {fieldError.override ? (
            <FieldError>{fieldError.override}</FieldError>
          ) : (
            <FieldDescription>
              {canOverride ? t('ipd.admit.overrideHint') : t('ipd.admit.overrideNotAllowed')}
            </FieldDescription>
          )}
        </Field>
      )}

      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {canAdmit && (
          <Button className="min-h-11" disabled={busy || !bedId || (!genderOk && !canOverride)} onClick={() => void run('admit')}>
            {t('ipd.admit.submit')}
          </Button>
        )}
        {canRequest && (
          <Button variant="outline" className="min-h-11" disabled={busy || !bedId} onClick={() => void run('reserve')}>
            {t('ipd.admit.reserve')}
          </Button>
        )}
        {canRequest && (
          <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => setCancelling(true)}>
            {t('ipd.admit.cancelRequest')}
          </Button>
        )}
      </div>
      <ReasonDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={t('ipd.admit.cancelTitle', { name: request.patient.fullName })}
        confirmLabel={t('ipd.admit.cancelRequest')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => void cancel(reason)}
      />
    </section>
  );
}

export function PriorityBadge({ priority }: { priority: string }) {
  const { t } = useTranslation();
  return (
    <StatusBadge tone={priority === 'EMERGENCY' ? 'danger' : priority === 'URGENT' ? 'warning' : 'neutral'}>
      {t(`ipd.priority.${priority}`)}
    </StatusBadge>
  );
}
