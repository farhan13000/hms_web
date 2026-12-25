import { useQueryClient } from '@tanstack/react-query';
import { Siren } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { activateCode } from '@/api/generated/er/er';
import type { ErActivateCodeType } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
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
import { cn } from '@/lib/utils';
import { CODE_TYPES, erErrorText, invalidateEr } from './utils';

/**
 * "Activate code" in one tap (spec W1 note 5): pick the code and say where; the API pages the team and opens the
 * code timeline. From a patient's ER visit the patient and location are filled in.
 */
export function ActivateCodeButton({
  visit,
  defaultType = 'BLUE',
  size = 'default',
  compact = false,
  className,
}: {
  visit?: { id: string; patientId: string; location: string };
  defaultType?: ErActivateCodeType;
  size?: 'default' | 'lg';
  /** The top bar: the label shows only on wide screens. */
  compact?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const can = usePermission('code.activate');
  const [open, setOpen] = useState(false);
  if (!can) return null;
  return (
    <>
      <Button
        type="button"
        variant="destructive"
        className={cn('min-h-11', size === 'lg' && 'h-12 px-5 text-base', className)}
        onClick={() => setOpen(true)}
        aria-label={compact ? t('er.code.activate') : undefined}
      >
        <Siren aria-hidden />
        <span className={cn(compact && 'hidden lg:inline')}>{t('er.code.activate')}</span>
      </Button>
      {open && <ActivateCodeDialog visit={visit} defaultType={defaultType} onClose={() => setOpen(false)} />}
    </>
  );
}

function ActivateCodeDialog({
  visit,
  defaultType,
  onClose,
}: {
  visit?: { id: string; patientId: string; location: string };
  defaultType: ErActivateCodeType;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [type, setType] = useState<ErActivateCodeType>(defaultType);
  const [location, setLocation] = useState(visit?.location ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (location.trim().length < 2) {
      setError(t('er.code.locationNeeded'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const code = await activateCode({
        type,
        location: location.trim(),
        ...(visit ? { visitId: visit.id, patientId: visit.patientId } : {}),
      });
      toast.success(t('er.code.activated', { no: code.codeNo }));
      void invalidateEr(queryClient);
      onClose();
      void navigate(`/er/codes/${code.id}`);
    } catch (err) {
      setError(erErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{t('er.code.title')}</DialogTitle>
            <DialogDescription>{t('er.code.text')}</DialogDescription>
          </DialogHeader>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t('er.code.type')}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {CODE_TYPES.map((c) => (
                <label
                  key={c}
                  className={cn(
                    'flex min-h-12 cursor-pointer items-center justify-center rounded-md border-2 px-2 text-center font-semibold',
                    type === c ? 'border-red-700 bg-red-50 text-red-900' : 'border-input',
                  )}
                >
                  <input
                    type="radio"
                    name={`${id}-type`}
                    value={c}
                    checked={type === c}
                    onChange={() => setType(c)}
                    className="sr-only"
                  />
                  {t(`er.codeType.${c}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <Field data-invalid={!!error}>
            <FieldLabel htmlFor={`${id}-loc`}>{t('er.code.location')}</FieldLabel>
            <Input
              id={`${id}-loc`}
              className="h-11"
              value={location}
              autoFocus={!visit}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={t('er.code.locationHint')}
            />
            {error && <FieldError>{error}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="destructive" className="min-h-11" disabled={busy}>
              <Siren aria-hidden />
              {t('er.code.confirm', { type: t(`er.codeType.${type}`) })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
