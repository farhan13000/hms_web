import { useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import { Label } from '@/components/ui/label';
import { COUNTER_FLAGS } from './utils';

export type Flag = (typeof COUNTER_FLAGS)[number];

/**
 * Check-in or walk-in: ask for priority flags (spec W3 note 3) and confirm with Enter. 60+ and under-5 are set by the
 * API from the age, so they are only mentioned here.
 */
export function CheckInDialog({
  open,
  title,
  description,
  confirmLabel,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  pending: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (flags: Flag[]) => void;
}) {
  const { t } = useTranslation();
  const [flags, setFlags] = useState<Flag[]>([]);
  const toggle = (f: Flag, on: boolean) => setFlags((all) => (on ? [...all, f] : all.filter((x) => x !== f)));
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) {
          setFlags([]);
          onCancel();
        }
      }}
    >
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            onConfirm(flags);
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('opd.flags.title')}</legend>
            {COUNTER_FLAGS.map((f) => (
              <div key={f} className="flex min-h-11 items-center gap-3">
                <Checkbox
                  id={`flag-${f}`}
                  checked={flags.includes(f)}
                  onCheckedChange={(v) => toggle(f, v === true)}
                />
                <Label htmlFor={`flag-${f}`} className="text-base">
                  {t(`opd.flags.${f}`)}
                </Label>
              </div>
            ))}
            <p className="text-sm text-muted-foreground">{t('opd.flags.auto')}</p>
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={pending}
              onClick={onCancel}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" autoFocus disabled={pending}>
              {pending ? t('common.saving') : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
