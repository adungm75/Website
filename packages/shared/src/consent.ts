import { z } from 'zod';

/**
 * The version of the consent text (section 8.10). Change it whenever the text the learner reads
 * changes: everyone is then asked again before their next exam (US-40 criterion 1).
 */
export const CONSENT_VERSION = '2026-11-30';

/**
 * Where the learner stands (US-40): `chua` never agreed to this version, `dong_y` agreed,
 * `da_rut` agreed then withdrew (the exam goes on, without the camera).
 */
export const CONSENT_STATES = ['chua', 'dong_y', 'da_rut'] as const;
export type ConsentState = (typeof CONSENT_STATES)[number];

/** `GET /api/me/consent` (C2, H3). */
export const consentStatusSchema = z.object({
  version: z.string(),
  state: z.enum(CONSENT_STATES),
  /** When the learner agreed to this version, when they withdrew. */
  grantedAt: z.iso.datetime().nullable(),
  withdrawnAt: z.iso.datetime().nullable(),
});
export type ConsentStatus = z.infer<typeof consentStatusSchema>;

/** `POST /api/me/consent`: the version the learner read. */
export const grantConsentSchema = z.object({ version: z.string().min(1).max(32) });
