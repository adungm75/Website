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

/** `POST /api/me/consent`: the version the learner read. */
export const grantConsentSchema = z.object({ version: z.string().min(1).max(32) });

/** A link mailed to a parent works this long (US-41 criterion 1). */
export const PARENT_LINK_DAYS = 7;

/**
 * The parent's side, for a learner under 16 (US-41): `khong_can` not needed, `chua_gui` no
 * request yet (or the last one expired), `cho` a link was mailed and waits, `dong_y` a parent
 * agreed.
 */
export const PARENT_STATES = ['khong_can', 'chua_gui', 'cho', 'dong_y'] as const;
export type ParentState = (typeof PARENT_STATES)[number];

export const parentStatusSchema = z.object({
  state: z.enum(PARENT_STATES),
  /** Where the last link went. */
  email: z.string().nullable(),
  /** Until when that link works. */
  expiresAt: z.iso.datetime().nullable(),
  /** Who agreed, and when. */
  granterName: z.string().nullable(),
  grantedAt: z.iso.datetime().nullable(),
});
export type ParentStatus = z.infer<typeof parentStatusSchema>;

/** `GET /api/me/consent` (C2, H3). */
export const consentStatusSchema = z.object({
  version: z.string(),
  state: z.enum(CONSENT_STATES),
  /** When the learner agreed to this version, when they withdrew. */
  grantedAt: z.iso.datetime().nullable(),
  withdrawnAt: z.iso.datetime().nullable(),
  /** US-41: a parent's consent, for a learner under 16. */
  parent: parentStatusSchema,
});
export type ConsentStatus = z.infer<typeof consentStatusSchema>;

/** `POST /api/me/consent/parent`. */
export const parentRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Email của phụ huynh không hợp lệ.')),
});

/** `POST /api/parent-consent/view` and `/agree`: the token travels in the body, never the URL. */
export const parentTokenSchema = z.object({ token: z.string().max(100) });

export const PARENT_RELATIONSHIPS = ['Bố', 'Mẹ', 'Người giám hộ'] as const;

export const parentAgreeSchema = parentTokenSchema.extend({
  name: z.string().trim().min(1, 'Hãy nhập họ và tên.').max(100, 'Họ và tên tối đa 100 ký tự.'),
  relationship: z.enum(PARENT_RELATIONSHIPS, { error: 'Hãy chọn quan hệ với học sinh.' }),
});

/** What the parent's page shows (`/dong-y/:token`). */
export const parentLinkSchema = z.object({
  /** `het_han` also covers a link that never existed or was replaced by a newer one. */
  state: z.enum(['cho', 'dong_y', 'het_han']),
  learnerName: z.string().nullable(),
  expiresAt: z.iso.datetime().nullable(),
});
export type ParentLink = z.infer<typeof parentLinkSchema>;
