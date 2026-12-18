// Pieces the inpatient pharmacy screens share: a dialog shell, the witness sign-in fields, the bag + drug labels.
import { forwardRef, useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { PharmacyIndent } from '@/api/generated/model';
import { Barcode } from '@/components/hms/Barcode';
import { PasswordInput } from '@/components/hms/PasswordInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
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
import { formatDate, formatDateTime } from '@/lib/format';
import { indentFor, PRIORITY_TONE } from './utils';

/** A dialog with a form: Enter submits, the button is disabled while saving, closing is blocked while saving. */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  pending,
  onSubmit,
  children,
  wide,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  submitLabel: ReactNode;
  pending: boolean;
  onSubmit: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className={wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          {children}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={pending}>
              {pending ? t('common.saving') : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type WitnessValue = { username: string; password: string };

/**
 * A second person signs with their own username + password (Schedule X / NDPS). The API checks the login and that
 * the person may do this; a wrong one comes back as WITNESS_INVALID.
 */
export function WitnessFields({
  value,
  onChange,
  error,
}: {
  value: WitnessValue;
  onChange: (next: WitnessValue) => void;
  error?: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <fieldset className="space-y-3 rounded-md border border-red-300 bg-red-50/50 p-3">
      <legend className="px-1 text-sm font-semibold text-red-800">{t('ipPharmacy.witness.title')}</legend>
      <p className="text-sm text-muted-foreground">{t('ipPharmacy.witness.hint')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field data-invalid={!!error}>
          <FieldLabel htmlFor={`${id}-u`}>{t('ipPharmacy.witness.username')}</FieldLabel>
          <Input
            id={`${id}-u`}
            className="h-11"
            autoComplete="off"
            value={value.username}
            aria-invalid={!!error || undefined}
            onChange={(e) => onChange({ ...value, username: e.target.value })}
          />
        </Field>
        <Field data-invalid={!!error}>
          <FieldLabel htmlFor={`${id}-p`}>{t('ipPharmacy.witness.password')}</FieldLabel>
          <PasswordInput
            id={`${id}-p`}
            autoComplete="off"
            value={value.password}
            aria-invalid={!!error || undefined}
            onChange={(e) => onChange({ ...value, password: e.target.value })}
          />
        </Field>
      </div>
      {error && <FieldError>{error}</FieldError>}
    </fieldset>
  );
}

/** A number box for units (whole numbers, 44 px high). */
export const QtyInput = forwardRef<
  HTMLInputElement,
  { id?: string; label: string; value: number; min?: number; max?: number; onChange: (n: number) => void }
>(function QtyInput({ id, label, value, min = 0, max, onChange }, ref) {
  return (
    <Input
      ref={ref}
      id={id}
      type="number"
      inputMode="numeric"
      aria-label={label}
      className="h-11 w-24 text-right tabular-nums"
      min={min}
      max={max}
      value={Number.isFinite(value) ? value : ''}
      onChange={(e) => {
        const n = Math.trunc(Number(e.target.value));
        onChange(Number.isFinite(n) ? n : 0);
      }}
    />
  );
});

/**
 * The labels for a bag (A4 sheet, cut by hand): one bag label with the indent no. as a barcode (the ward scans it
 * to receive) and one label per picked batch with the drug, batch, expiry, quantity and the patient.
 */
export function IndentLabels({ indent, hospital }: { indent: PharmacyIndent; hospital?: string }) {
  const { t } = useTranslation();
  const picks = indent.lines.flatMap((l) => l.picks.map((p) => ({ line: l, pick: p })));
  return (
    <div className="grid grid-cols-2 gap-3 text-[11px] text-black">
      <div className="col-span-2 space-y-1 border-2 border-black p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs">{hospital ?? t('app.fullName')}</p>
            <p className="text-base font-bold">{indentFor(indent)}</p>
            <p>
              {indent.ward?.name ?? indent.toStore?.name ?? ''} · {t(`ipPharmacy.type.${indent.type}`)}
            </p>
          </div>
          <StatusBadge tone={PRIORITY_TONE[indent.priority] ?? 'neutral'}>
            {t(`ipPharmacy.priority.${indent.priority}`)}
          </StatusBadge>
        </div>
        <Barcode value={indent.indentNo} height={44} />
        <p className="font-mono text-sm font-semibold">{indent.indentNo}</p>
        <p>
          {t('ipPharmacy.labels.items', { n: picks.length })} ·{' '}
          {indent.dispatchedAt ? formatDateTime(indent.dispatchedAt) : formatDateTime(indent.raisedAt)}
        </p>
      </div>
      {picks.map(({ line, pick }) => (
        <div key={pick.id} className="space-y-0.5 border border-black p-2">
          <p className="text-sm font-bold">{line.item.name}</p>
          <p>
            {t('ipPharmacy.labels.qty', { n: pick.qty, unit: line.item.unit })} ·{' '}
            {line.item.schedule !== 'NONE' && t(`stock.schedule.${line.item.schedule}`)}
          </p>
          <p className="font-mono">
            {t('ipPharmacy.labels.batch', { no: pick.batchNo, exp: formatDate(pick.expiry) })}
          </p>
          {indent.patient && (
            <p>
              {indent.patient.name} · {indent.admission?.ipNo}
            </p>
          )}
          <p className="text-[10px]">{indent.indentNo}</p>
        </div>
      ))}
    </div>
  );
}
