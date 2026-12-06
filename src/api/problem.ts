import { isAxiosError } from 'axios';
import type { Problem } from './generated/model';

/** The RFC 7807 body of a failed API call, or undefined (network error, or not an API error). */
export function problemOf(error: unknown): Problem | undefined {
  if (!isAxiosError(error)) return undefined;
  const data: unknown = error.response?.data;
  if (data && typeof data === 'object' && typeof (data as { code?: unknown }).code === 'string') {
    return data as Problem;
  }
  return undefined;
}

/** True when the request never got an answer (API down, no network). */
export const isNetworkError = (error: unknown): boolean => isAxiosError(error) && !error.response;

/**
 * VALIDATION_FAILED errors[] keyed by form field: { path: "body.newPassword", message } → { newPassword: message }.
 * The messages are the API's English text; forms show their own translated text where they have one.
 */
export function fieldErrorsOf(problem: Problem | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of problem?.errors ?? []) {
    const field = e.path.replace(/^(body|query|params)\./, '');
    out[field] ??= e.message;
  }
  return out;
}
