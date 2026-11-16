import { z } from 'zod';
import { roleSchema, schoolTypeSchema } from './constants';
import { normalizePhoneNumber } from './phone';

/** Section 8.1. The order here is not the display order; `GET /api/config` decides that. */
export const SIGN_IN_METHODS = ['google', 'microsoft', 'email', 'phone'] as const;
export const signInMethodSchema = z.enum(SIGN_IN_METHODS);
export type SignInMethod = z.infer<typeof signInMethodSchema>;

/** Wrong passwords and wrong OTPs allowed per account before a temporary lock (section 8.1). */
export const MAX_FAILED_ATTEMPTS = 5;
export const FAILED_ATTEMPT_WINDOW_MINUTES = 15;

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Mật khẩu cần ít nhất ${PASSWORD_MIN_LENGTH} ký tự.`)
  .max(PASSWORD_MAX_LENGTH, `Mật khẩu dài tối đa ${PASSWORD_MAX_LENGTH} ký tự.`);

export const personNameSchema = z
  .string()
  .trim()
  .min(1, 'Vui lòng nhập họ tên.')
  .max(100, 'Họ tên dài tối đa 100 ký tự.');

/** Accepts what people type (`0901 234 567`) and yields the stored E.164 form. */
export const phoneNumberSchema = z.string().transform((value, ctx) => {
  const normalized = normalizePhoneNumber(value);
  if (!normalized) {
    ctx.addIssue({ code: 'custom', message: 'Số điện thoại không hợp lệ.' });
    return z.NEVER;
  }
  return normalized;
});

/** Addresses are compared in lower case, without the spaces a phone keyboard likes to add. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Địa chỉ email không hợp lệ.'));

/** `POST /api/auth/sign-up/email` */
export const emailSignUpSchema = z.object({
  name: personNameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type EmailSignUpInput = z.input<typeof emailSignUpSchema>;

/** `GET /api/config`: what a signed-out visitor may know about this installation. */
export const publicConfigSchema = z.object({
  schoolType: schoolTypeSchema,
  schoolName: z.string().nullable(),
  systemName: z.string(),
  /** Enabled sign-in methods in the order the sign-in page shows them. */
  signInMethods: z.array(signInMethodSchema),
  /** True only in development: the quick sign-in page for the seeded accounts exists. */
  devLogin: z.boolean(),
});
export type PublicConfig = z.infer<typeof publicConfigSchema>;

/** A calendar day without a time, `YYYY-MM-DD`. */
export const isoDateSchema = z.iso.date('Ngày không hợp lệ.');

/** `GET /api/me` */
export const meSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  emailVerified: z.boolean(),
  phoneNumber: z.string().nullable(),
  role: roleSchema,
  /** Learner or staff code (`ma_so`). */
  code: z.string().nullable(),
  homeClass: z.string().nullable(),
  birthDate: isoDateSchema.nullable(),
  /** False for accounts that only sign in through Google or Microsoft. */
  hasPassword: z.boolean(),
  /** Linked external sign-in providers. */
  linkedProviders: z.array(z.enum(['google', 'microsoft'])),
  /** High school only: a learner must enter a birth date before using the system. */
  needsBirthDate: z.boolean(),
});
export type Me = z.infer<typeof meSchema>;

/** `PATCH /api/me`: only the fields that are present change. */
export const updateProfileSchema = z
  .object({
    name: personNameSchema,
    birthDate: isoDateSchema.refine((day) => day >= '1900-01-01', 'Ngày sinh không hợp lệ.'),
    /** An empty string clears the code. */
    code: z
      .string()
      .trim()
      .max(20, 'Mã số dài tối đa 20 ký tự.')
      .regex(/^[A-Za-z0-9._-]*$/, 'Mã số chỉ gồm chữ không dấu, số, dấu chấm, gạch ngang.')
      .transform((value) => (value === '' ? null : value)),
  })
  .partial();
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;

/** `POST /api/phone/sign-up`: the OTP proves the number, then the account gets a password. */
export const phoneSignUpSchema = z.object({
  phoneNumber: phoneNumberSchema,
  code: z.string().trim().min(1, 'Vui lòng nhập mã OTP.'),
  name: personNameSchema,
  password: passwordSchema,
});
export type PhoneSignUpInput = z.input<typeof phoneSignUpSchema>;

/** One row of `GET /api/admin/users`. */
export const adminUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  role: roleSchema,
  code: z.string().nullable(),
  homeClass: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

export const adminUserQuerySchema = z.object({
  /** Matches name, email, phone number or code. */
  q: z.string().trim().max(100).optional(),
  role: roleSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type AdminUserQuery = z.input<typeof adminUserQuerySchema>;

export const adminUserListSchema = z.object({
  items: z.array(adminUserSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type AdminUserList = z.infer<typeof adminUserListSchema>;

/**
 * `PATCH /api/admin/users/:id/role`: an administrator grants or withdraws the teacher role.
 * Administrators themselves come from `ADMIN_EMAIL` or the seed, never from this endpoint.
 */
export const changeRoleSchema = z.object({ role: z.enum(['nguoi_hoc', 'nguoi_day']) });
export type ChangeRoleInput = z.infer<typeof changeRoleSchema>;
