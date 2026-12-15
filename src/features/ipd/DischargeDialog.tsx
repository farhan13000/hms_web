import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { dischargeIpdPatient } from '@/api/generated/ipd/ipd';
import type { IpdAdmissionDetail, IpdDischarge } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/features/patients/fields';
import { invalidateIpd, ipdErrorText } from './utils';

const TYPES = ['NORMAL', 'REFERRED', 'LAMA', 'DAMA', 'ABSCONDED', 'EXPIRED'] as const;
type DischargeType = (typeof TYPES)[number];

/** Which signed form a discharge type needs on file first (BR-14). */
const FORM_FOR: Partial<Record<DischargeType, 'LAMA_FORM' | 'DAMA_FORM'>> = {
  LAMA: 'LAMA_FORM',
  DAMA: 'DAMA_FORM',
};

/**
 * W7 special discharges, each with its own details: referral (hospital), LAMA / DAMA (signed form uploaded +
 * witness), absconded (last seen), death (cause and time). A normal discharge needs every mandatory clearance;
 * the API's list of pending items is shown if one is still open.
 */
export function DischargeDialog({
  admission,
  open,
  onOpenChange,
}: {
  admission: IpdAdmissionDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [type, setType] = useState<DischargeType>(
    admission.status === 'DISCHARGE_ADVISED' ? 'NORMAL' : 'LAMA',
  );
  const [v, setV] = useState({
    note: '',
    witnessName: '',
    witnessRelation: '',
    referredTo: '',
    causeOfDeath: '',
    deathAt: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = FORM_FOR[type];
  const hasForm = !form || admission.documents.some((d) => d.kind === form);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const need: Record<string, string> = {};
    if (type === 'REFERRED' && v.referredTo.trim().length < 2) need.referredTo = t('ipd.discharge.errors.referredTo');
    if ((type === 'LAMA' || type === 'DAMA') && v.witnessName.trim().length < 2) {
      need.witnessName = t('ipd.discharge.errors.witness');
    }
    if (type === 'EXPIRED') {
      if (v.causeOfDeath.trim().length < 3) need.causeOfDeath = t('ipd.discharge.errors.cause');
      if (!v.deathAt) need.deathAt = t('ipd.discharge.errors.deathAt');
    }
    if (type === 'ABSCONDED' && !v.note.trim()) need.note = t('ipd.discharge.errors.note');
    setErrors(need);
    if (Object.keys(need).length) return;
    const body: IpdDischarge = {
      type,
      ...(v.note.trim() ? { note: v.note.trim() } : {}),
      ...(v.witnessName.trim() ? { witnessName: v.witnessName.trim() } : {}),
      ...(v.witnessRelation.trim() ? { witnessRelation: v.witnessRelation.trim() } : {}),
      ...(v.referredTo.trim() ? { referredTo: v.referredTo.trim() } : {}),
      ...(v.causeOfDeath.trim() ? { causeOfDeath: v.causeOfDeath.trim() } : {}),
      ...(v.deathAt ? { deathAt: new Date(v.deathAt).toISOString() } : {}),
    };
    setBusy(true);
    setError(null);
    try {
      await dischargeIpdPatient(admission.id, body);
      toast.success(t('ipd.discharge.done', { name: admission.patient.fullName }));
      await invalidateIpd(queryClient);
      onOpenChange(false);
    } catch (err) {
      const problem = problemOf(err);
      if (problem?.code === 'CLEARANCE_PENDING') {
        const items = (problem.errors ?? []).map((x) => t(`ipd.checklist.${x.path.replace('checklist.', '')}`));
        setError(t('ipd.discharge.pending', { items: items.join(', ') }));
      } else {
        if (problem?.errors?.length) setErrors(Object.fromEntries(problem.errors.map((x) => [x.path, x.message])));
        setError(ipdErrorText(t, err));
      }
    } finally {
      setBusy(false);
    }
  };

  const text = (key: keyof typeof v, label: string, multiline = false, type = 'text') => (
    <Field data-invalid={!!errors[key]}>
      <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
      {multiline ? (
        <Textarea id={`${id}-${key}`} rows={2} value={v[key]} onChange={set(key)} aria-invalid={!!errors[key]} />
      ) : (
        <Input id={`${id}-${key}`} type={type} className="h-11" value={v[key]} onChange={set(key)} aria-invalid={!!errors[key]} />
      )}
      {errors[key] && <FieldError>{errors[key]}</FieldError>}
    </Field>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{t('ipd.discharge.title', { name: admission.patient.fullName })}</DialogTitle>
            <DialogDescription>{t('ipd.discharge.text')}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`${id}-type`}>{t('ipd.discharge.type')}</FieldLabel>
            <NativeSelect
              id={`${id}-type`}
              value={type}
              onChange={(e) => setType(e.target.value as DischargeType)}
              options={TYPES.map((x) => [x, t(`ipd.dischargeType.${x}`)])}
            />
          </Field>
          {(type === 'NORMAL' || type === 'REFERRED') && admission.status !== 'DISCHARGE_ADVISED' && (
            <p className="text-sm text-amber-800">{t('ipd.discharge.adviseFirst')}</p>
          )}
          {type === 'REFERRED' && text('referredTo', t('ipd.discharge.referredTo'))}
          {form && !hasForm && <p className="text-sm text-amber-800">{t('ipd.discharge.uploadForm')}</p>}
          {(type === 'LAMA' || type === 'DAMA') && (
            <div className="grid gap-3 sm:grid-cols-2">
              {text('witnessName', t('ipd.discharge.witnessName'))}
              {text('witnessRelation', t('ipd.discharge.witnessRelation'))}
            </div>
          )}
          {type === 'EXPIRED' && (
            <>
              {text('causeOfDeath', t('ipd.discharge.cause'), true)}
              {text('deathAt', t('ipd.discharge.deathAt'), false, 'datetime-local')}
            </>
          )}
          {text('note', t(type === 'ABSCONDED' ? 'ipd.discharge.lastSeen' : 'ipd.discharge.note'), true)}
          {error && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant={type === 'EXPIRED' ? 'destructive' : 'default'} className="min-h-11" disabled={busy || !hasForm}>
              {t('ipd.discharge.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
