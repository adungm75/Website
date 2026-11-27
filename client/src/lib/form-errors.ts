import type { z } from 'zod';
import { ApiError } from './api';

/**
 * Messages per field from a refused API call: the server lists them as
 * `details: [{ path, message }]` on 400 (validation) and 409 (duplicate) answers.
 */
export function serverFieldErrors<Field extends string>(
  error: unknown,
): Partial<Record<Field, string>> {
  const errors: Partial<Record<Field, string>> = {};
  if (!(error instanceof ApiError) || !Array.isArray(error.details)) return errors;
  for (const detail of error.details as { path?: unknown; message?: unknown }[]) {
    if (typeof detail.path === 'string' && typeof detail.message === 'string') {
      errors[detail.path as Field] ??= detail.message;
    }
  }
  return errors;
}

/** First message per field of a failed Zod parse, keyed by the field name. */
export function fieldErrors<Field extends string>(
  error: z.ZodError,
): Partial<Record<Field, string>> {
  const errors: Partial<Record<Field, string>> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0]) as Field;
    errors[field] ??= issue.message;
  }
  return errors;
}
