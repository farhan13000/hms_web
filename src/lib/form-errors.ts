import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { fieldErrorsOf, isNetworkError, problemOf } from '@/api/problem';
import i18n from '@/i18n';

/**
 * Puts a failed save's API error where the user will see it:
 * - a known error code (e.g. CODE_EXISTS) → a translated message on its field;
 * - VALIDATION_FAILED → each `body.<field>` message on that field (translated where the form has its own text);
 * - anything else → returned as a message for the top of the form.
 * Returns null when every error landed on a field.
 */
export function applyApiError<T extends FieldValues>(
  form: { setError: UseFormSetError<T> },
  error: unknown,
  options: {
    /** error code → [field, i18n key] */
    codes?: Record<string, [Path<T>, string]>;
    /** fields the form shows (others go to the top message) and their own i18n text, if any */
    fields?: Partial<Record<Path<T>, string | true>>;
  } = {},
): string | null {
  const problem = problemOf(error);
  const byCode = problem && options.codes?.[problem.code];
  if (byCode) {
    form.setError(byCode[0], { message: byCode[1] }, { shouldFocus: true });
    return null;
  }
  if (problem?.code === 'VALIDATION_FAILED' && options.fields) {
    const apiFields = fieldErrorsOf(problem);
    const leftovers: string[] = [];
    for (const [field, message] of Object.entries(apiFields)) {
      // "value.prefix" (settings) and "consultationFee" both map to the form field of the same path
      const own = options.fields[field as Path<T>];
      if (own) form.setError(field as Path<T>, { message: own === true ? message : own });
      else leftovers.push(message);
    }
    if (leftovers.length === 0) return null;
    return leftovers.join(' ');
  }
  if (isNetworkError(error)) return i18n.t('errors.network');
  return problem?.detail ?? i18n.t('errors.generic');
}

/** A field error message: an i18n key from our schemas, or the API's own text. */
export const errorText = (message: string | undefined): string | undefined =>
  message === undefined ? undefined : i18n.exists(message) ? i18n.t(message) : message;
