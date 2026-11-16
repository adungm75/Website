import { z } from 'zod';

/**
 * Error codes shared by every endpoint. Modules add their own domain codes
 * (for example `SESSION_NOT_OPEN`) next to the rule they enforce.
 */
export const COMMON_ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
] as const;
export type CommonErrorCode = (typeof COMMON_ERROR_CODES)[number];

/** Every failed API call answers with this body; `message` is Vietnamese and safe to show. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;

/** `GET /api/health` */
export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  database: z.enum(['ok', 'down']),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** `GET /api/time`: the server clock is the only clock that decides exam timing. */
export const serverTimeResponseSchema = z.object({
  now: z.iso.datetime(),
  epochMs: z.number().int(),
});
export type ServerTimeResponse = z.infer<typeof serverTimeResponseSchema>;
