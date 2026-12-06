import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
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
import { Textarea } from '@/components/ui/textarea';

/** Cancel / refund / reverse: the user must type a reason (it goes into the audit log). */
export function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  minLength = 5,
  pending = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: ReactNode;
  minLength?: number;
  pending?: boolean;
  onConfirm: (reason: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const tooShort = reason.trim().length < minLength;

  const change = (next: boolean) => {
    if (pending) return;
    if (!next) {
      setReason('');
      setTouched(false);
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setTouched(true);
            if (!tooShort) onConfirm(reason.trim());
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <Field data-invalid={touched && tooShort}>
            <FieldLabel htmlFor={id}>{t('reason.label')}</FieldLabel>
            <Textarea
              id={id}
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={touched && tooShort}
              placeholder={t('reason.placeholder')}
            />
            {touched && tooShort && <FieldError>{t('reason.required', { min: minLength })}</FieldError>}
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => change(false)}
              className="min-h-11"
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="destructive" disabled={pending} className="min-h-11">
              {pending ? t('common.saving') : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
