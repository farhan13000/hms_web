import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  acceptIpdTransfer,
  cancelIpdTransfer,
  completeIpdTransfer,
  requestIpdTransfer,
  useGetIpdBedBoard,
  useListIpdWards,
} from '@/api/generated/ipd/ipd';
import type { IpdTransfer } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { usePermission } from '@/auth/usePermission';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { invalidateIpd, ipdErrorText } from './utils';

const TYPES = ['BED', 'WARD', 'STEP_UP', 'STEP_DOWN', 'UPGRADE', 'DOWNGRADE'] as const;
const HANDOVER = ['pendingMeds', 'linesDrains', 'belongings', 'reports'] as const;

/** Free beds of one ward, for the target-bed choice (none until a ward is chosen). */
function FreeBedSelect({
  id,
  wardId,
  value,
  onChange,
  exceptBedId,
}: {
  id: string;
  wardId: string;
  value: string;
  onChange: (bedId: string) => void;
  exceptBedId?: string;
}) {
  const { t } = useTranslation();
  const free = useGetIpdBedBoard({ status: 'AVAILABLE', wardId }, { query: { enabled: !!wardId } });
  const beds = (free.data?.beds ?? []).filter((b) => b.id !== exceptBedId);
  return (
    <NativeSelect
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      emptyLabel={beds.length ? t('ipd.transfer.anyBedLater') : t('ipd.admit.noFreeBed')}
      options={beds.map((b) => [b.id, `${b.code} · ${t(`ipd.category.${b.category}`)}`])}
    />
  );
}

/** W6 step 1: request a transfer (type, urgency, reason, target ward and, if known, the bed). */
export function TransferRequestDialog({
  admissionId,
  currentBedId,
  open,
  onOpenChange,
}: {
  admissionId: string;
  currentBedId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const wards = useListIpdWards({ includeInactive: 'false' });
  const [type, setType] = useState<(typeof TYPES)[number]>('WARD');
  const [urgency, setUrgency] = useState<'TODAY' | 'IMMEDIATE'>('TODAY');
  const [reason, setReason] = useState('');
  const [wardId, setWardId] = useState('');
  const [bedId, setBedId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ward = wards.data?.items.find((w) => w.id === wardId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3 || !wardId) return setError(t('ipd.transfer.errors.required'));
    setBusy(true);
    setError(null);
    try {
      const tr = await requestIpdTransfer(admissionId, {
        type,
        urgency,
        reason: reason.trim(),
        toWardId: wardId,
        ...(bedId ? { toBedId: bedId } : {}),
      });
      toast.success(t('ipd.transfer.requested', { no: tr.transferNo }));
      await invalidateIpd(queryClient);
      onOpenChange(false);
    } catch (err) {
      setError(ipdErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{t('ipd.transfer.requestTitle')}</DialogTitle>
            <DialogDescription>{t('ipd.transfer.requestText')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${id}-type`}>{t('ipd.transfer.type')}</FieldLabel>
              <NativeSelect
                id={`${id}-type`}
                value={type}
                onChange={(e) => setType(e.target.value as typeof type)}
                options={TYPES.map((v) => [v, t(`ipd.transferType.${v}`)])}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-urgency`}>{t('ipd.transfer.urgency')}</FieldLabel>
              <NativeSelect
                id={`${id}-urgency`}
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as typeof urgency)}
                options={[
                  ['TODAY', t('ipd.urgency.TODAY')],
                  ['IMMEDIATE', t('ipd.urgency.IMMEDIATE')],
                ]}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-ward`}>{t('ipd.transfer.toWard')}</FieldLabel>
              <NativeSelect
                id={`${id}-ward`}
                value={wardId}
                emptyLabel={t('ipd.admit.chooseWard')}
                onChange={(e) => {
                  setWardId(e.target.value);
                  setBedId('');
                }}
                options={(wards.data?.items ?? []).map((w) => [w.id, `${w.code} · ${w.name}`])}
              />
              {ward?.acceptanceRequired && <FieldDescription>{t('ipd.transfer.needsAcceptance')}</FieldDescription>}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-bed`}>{t('ipd.transfer.toBed')}</FieldLabel>
              <FreeBedSelect id={`${id}-bed`} wardId={wardId} value={bedId} onChange={setBedId} exceptBedId={currentBedId} />
            </Field>
          </div>
          {type === 'UPGRADE' && <p className="text-sm text-amber-800">{t('ipd.transfer.upgradeConsent')}</p>}
          <Field>
            <FieldLabel htmlFor={`${id}-reason`}>{t('ipd.transfer.reason')}</FieldLabel>
            <Textarea id={`${id}-reason`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('ipd.transfer.request')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** W6 steps 2-5: accept (receiving ward), complete with the handover checklist, or cancel an open transfer. */
export function TransferActions({ transfer, acceptanceRequired }: { transfer: IpdTransfer; acceptanceRequired?: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const canAccept = usePermission('ipd.transfer.accept');
  const canMove = usePermission('ipd.transfer');
  const [completing, setCompleting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  if (transfer.status !== 'REQUESTED' && transfer.status !== 'ACCEPTED') return null;

  const accept = async () => {
    setBusy(true);
    try {
      await acceptIpdTransfer(transfer.id, {});
      toast.success(t('ipd.transfer.accepted', { no: transfer.transferNo }));
      await invalidateIpd(queryClient);
    } catch (err) {
      toast.error(ipdErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  const cancel = async (reason: string) => {
    setBusy(true);
    try {
      await cancelIpdTransfer(transfer.id, { reason });
      setCancelling(false);
      await invalidateIpd(queryClient);
    } catch (err) {
      toast.error(ipdErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap gap-2">
      {canAccept && transfer.status === 'REQUESTED' && (
        <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void accept()}>
          {t('ipd.transfer.accept')}
        </Button>
      )}
      {canMove && (
        <Button className="min-h-11" disabled={busy} onClick={() => setCompleting(true)}>
          {t('ipd.transfer.complete')}
        </Button>
      )}
      {canMove && (
        <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => setCancelling(true)}>
          {t('ipd.transfer.cancel')}
        </Button>
      )}
      <CompleteDialog
        transfer={transfer}
        acceptanceRequired={!!acceptanceRequired}
        open={completing}
        onOpenChange={setCompleting}
      />
      <ReasonDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={t('ipd.transfer.cancelTitle', { no: transfer.transferNo })}
        confirmLabel={t('ipd.transfer.cancel')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => void cancel(reason)}
      />
    </div>
  );
}

function CompleteDialog({
  transfer,
  acceptanceRequired,
  open,
  onOpenChange,
}: {
  transfer: IpdTransfer;
  acceptanceRequired: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const canOverride = usePermission('ipd.transfer.override');
  const [bedId, setBedId] = useState('');
  const [sbar, setSbar] = useState('');
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [override, setOverride] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needsOverride = acceptanceRequired && transfer.status !== 'ACCEPTED';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (sbar.trim().length < 10) next['handover.sbar'] = t('ipd.transfer.errors.sbar');
    for (const k of HANDOVER) if (!ticks[k]) next[`handover.${k}`] = t('ipd.transfer.errors.tick');
    if (!transfer.toBed && !bedId) next.toBedId = t('ipd.transfer.errors.bed');
    if (needsOverride && override.trim().length < 3) next.overrideReason = t('ipd.transfer.errors.override');
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError(null);
    try {
      await completeIpdTransfer(transfer.id, {
        ...(bedId ? { toBedId: bedId } : {}),
        handover: {
          sbar: sbar.trim(),
          pendingMeds: !!ticks.pendingMeds,
          linesDrains: !!ticks.linesDrains,
          belongings: !!ticks.belongings,
          reports: !!ticks.reports,
        },
        ...(needsOverride ? { overrideReason: override.trim() } : {}),
      });
      toast.success(t('ipd.transfer.completed', { no: transfer.transferNo }));
      await invalidateIpd(queryClient);
      onOpenChange(false);
    } catch (err) {
      const problem = problemOf(err);
      if (problem?.errors?.length) {
        setErrors(Object.fromEntries(problem.errors.map((x) => [x.path, x.message])));
      }
      setError(ipdErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{t('ipd.transfer.completeTitle', { no: transfer.transferNo })}</DialogTitle>
            <DialogDescription>
              {transfer.fromBed.code} → {transfer.toWard.code}
              {transfer.toBed ? ` · ${transfer.toBed.code}` : ''}
            </DialogDescription>
          </DialogHeader>
          {!transfer.toBed && (
            <Field data-invalid={!!errors.toBedId}>
              <FieldLabel htmlFor={`${id}-bed`}>{t('ipd.transfer.toBed')}</FieldLabel>
              <FreeBedSelect id={`${id}-bed`} wardId={transfer.toWard.id} value={bedId} onChange={setBedId} />
              {errors.toBedId && <FieldError>{errors.toBedId}</FieldError>}
            </Field>
          )}
          <Field data-invalid={!!errors['handover.sbar']}>
            <FieldLabel htmlFor={`${id}-sbar`}>{t('ipd.transfer.sbar')}</FieldLabel>
            <Textarea id={`${id}-sbar`} rows={3} value={sbar} onChange={(e) => setSbar(e.target.value)} />
            {errors['handover.sbar'] && <FieldError>{errors['handover.sbar']}</FieldError>}
          </Field>
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">{t('ipd.transfer.handover')}</legend>
            {HANDOVER.map((k) => (
              <label key={k} className="flex min-h-11 items-center gap-2 text-sm">
                <Checkbox
                  checked={!!ticks[k]}
                  onCheckedChange={(on) => setTicks((v) => ({ ...v, [k]: !!on }))}
                  aria-invalid={!!errors[`handover.${k}`]}
                />
                {t(`ipd.transfer.ticks.${k}`)}
                {errors[`handover.${k}`] && <span className="text-destructive">· {errors[`handover.${k}`]}</span>}
              </label>
            ))}
          </fieldset>
          {needsOverride && (
            <Field data-invalid={!!errors.overrideReason}>
              <FieldLabel htmlFor={`${id}-override`}>{t('ipd.transfer.overrideReason')}</FieldLabel>
              <Textarea
                id={`${id}-override`}
                rows={2}
                disabled={!canOverride}
                value={override}
                onChange={(e) => setOverride(e.target.value)}
              />
              <FieldDescription>
                {canOverride ? t('ipd.transfer.overrideHint') : t('ipd.transfer.waitAcceptance')}
              </FieldDescription>
            </Field>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy || (needsOverride && !canOverride)}>
              {t('ipd.transfer.complete')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TransferRow({ transfer }: { transfer: IpdTransfer }) {
  const { t } = useTranslation();
  const tone = transfer.status === 'COMPLETED' ? 'success' : transfer.status === 'CANCELLED' ? 'neutral' : 'warning';
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
      <span className="font-mono">{transfer.transferNo}</span>
      <StatusBadge tone={tone}>{t(`ipd.transferStatus.${transfer.status}`)}</StatusBadge>
      <span>
        {t(`ipd.transferType.${transfer.type}`)}: {transfer.fromBed.code} → {transfer.toWard.code}
        {transfer.toBed ? ` · ${transfer.toBed.code}` : ''}
      </span>
      <span className="text-muted-foreground">
        {transfer.reason} · {transfer.requestedBy.name} · {formatDateTime(transfer.requestedAt)}
      </span>
      {transfer.acceptOverrideReason && (
        <span className="text-amber-800">{t('ipd.transfer.overridden', { reason: transfer.acceptOverrideReason })}</span>
      )}
    </div>
  );
}
