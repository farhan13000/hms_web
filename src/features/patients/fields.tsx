import type { ComponentProps, ReactNode } from 'react';
import type { FieldError as RhfFieldError } from 'react-hook-form';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { errorText } from '@/lib/form-errors';
import { cn } from '@/lib/utils';

/** Label + control + (error or hint). */
export function PatientField({
  id,
  label,
  error,
  hint,
  className,
  children,
}: {
  id: string;
  label: ReactNode;
  error?: RhfFieldError;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const message = errorText(error?.message);
  return (
    <Field data-invalid={!!error} className={className}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {message ? (
        <FieldError>{message}</FieldError>
      ) : hint ? (
        <FieldDescription>{hint}</FieldDescription>
      ) : null}
    </Field>
  );
}

/**
 * A plain <select> styled like the inputs. At a counter it beats a pop-up list: Tab lands on it, typing "F"
 * picks Female, and it never steals focus. Options are [value, label] pairs; '' is the empty choice.
 */
export function NativeSelect({
  options,
  emptyLabel,
  className,
  ...props
}: ComponentProps<'select'> & { options: [string, string][]; emptyLabel?: string }) {
  return (
    <select
      className={cn(
        'h-11 w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-base shadow-xs outline-none',
        'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
        'aria-invalid:border-destructive aria-invalid:ring-destructive/20 disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
      {options.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}

/** A titled group of fields (one section of the registration form). */
export function FormSection({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <fieldset className="space-y-4 rounded-lg border p-4">
      <legend className="px-1 text-sm font-semibold text-muted-foreground">{title}</legend>
      {children}
    </fieldset>
  );
}
