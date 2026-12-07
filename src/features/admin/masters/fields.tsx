import type { ReactNode } from 'react';
import type { FieldError as RhfFieldError, UseFormRegisterReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { errorText } from '@/lib/form-errors';

/** Label + control + (error or hint), with the invalid state wired up. */
export function FormField({
  id,
  label,
  error,
  hint,
  children,
}: {
  id?: string;
  label: ReactNode;
  error?: RhfFieldError;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const message = errorText(error?.message);
  return (
    <Field data-invalid={!!error}>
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

/** Code + name, the first two fields of every master form. */
export function CodeAndName({
  code,
  name,
  errors,
}: {
  code: UseFormRegisterReturn;
  name: UseFormRegisterReturn;
  errors: { code?: RhfFieldError; name?: RhfFieldError };
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
      <FormField
        id="master-code"
        label={t('masters.common.code')}
        error={errors.code}
        hint={t('masters.common.codeHint')}
      >
        <Input
          id="master-code"
          autoFocus
          autoCapitalize="characters"
          spellCheck={false}
          className="h-11 font-mono uppercase"
          aria-invalid={!!errors.code}
          {...code}
        />
      </FormField>
      <FormField id="master-name" label={t('masters.common.name')} error={errors.name}>
        <Input id="master-name" className="h-11" aria-invalid={!!errors.name} {...name} />
      </FormField>
    </div>
  );
}

type Option = { id: string; code: string; name: string };
const NONE = '__none__';

/**
 * A select over picker options (active rows only). `current` keeps an item that is no longer active visible
 * when editing, so opening a form never silently changes it. `noneLabel` adds an empty choice.
 */
export function OptionSelect({
  id,
  value,
  onChange,
  options,
  current,
  placeholder,
  noneLabel,
  invalid,
  className,
  ariaLabel,
}: {
  id?: string;
  value: string | null;
  onChange: (value: string | null) => void;
  options: Option[] | undefined;
  current?: Option | null;
  placeholder?: string;
  noneLabel?: string;
  invalid?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const list = [...(options ?? [])];
  if (current && !list.some((o) => o.id === current.id)) list.unshift(current);
  return (
    <Select value={value ?? (noneLabel ? NONE : '')} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        aria-invalid={invalid}
        className={className ?? 'min-h-11 w-full'}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {noneLabel && <SelectItem value={NONE}>{noneLabel}</SelectItem>}
        {list.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.name} <span className="text-muted-foreground">({o.code})</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
