import {
  DEFAULT_SYSTEM_NAME,
  MAX_FAILED_ATTEMPTS,
  normalizePhoneNumber,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '@app/shared';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { emailOTP, phoneNumber } from 'better-auth/plugins';
import type { AcademicService } from '../academic/academic.service';
import type { Env } from '../common/env';
import type { Logger } from '../common/logger';
import type { PrismaClient } from '../common/prisma';
import type { Mailer } from '../notify/mailer';
import type { SmsSender } from '../notify/sms';
import {
  EMAIL_CODE_TTL_SECONDS,
  existingAccountEmail,
  otpSms,
  passwordResetEmail,
  passwordResetSms,
  SMS_CODE_TTL_SECONDS,
  verificationEmail,
} from './auth-messages';
import type { AuthRepository } from './auth.repository';

/**
 * The phone plugin insists on an e-mail address for every new user. Accounts opened with a
 * phone number have none (ADR 0003), so the plugin gets this placeholder and the `create`
 * hook below stores NULL instead.
 */
const NO_EMAIL_DOMAIN = '@phone.invalid';

/** Endpoints of the library that would sidestep the rules of section 8.1. */
const DISABLED_PATHS = [
  // Sign-in by e-mailed code would create accounts that have no password.
  '/sign-in/email-otp',
  // Lets anyone test codes without spending them.
  '/email-otp/check-verification-otp',
  // Opens an account as soon as a phone number is verified; POST /api/phone/sign-up does
  // that together with name and password.
  '/phone-number/verify',
  // Profile changes go through PATCH /api/me, which validates them.
  '/update-user',
];

export interface AuthDeps {
  env: Env;
  logger: Logger;
  prisma: PrismaClient;
  mailer: Mailer;
  sms: SmsSender;
  academic: AcademicService;
  repository: AuthRepository;
}

/**
 * Sign-in for the whole system (section 8.1), built on Better Auth: e-mail + password with a
 * mailed verification code, phone number + password with an SMS code, Google, and the school's
 * Microsoft tenant. It owns NGUOI_DUNG, TAI_KHOAN_LIEN_KET, PHIEN_DANG_NHAP and MA_XAC_MINH
 * through the Prisma models of the same shape (ADR 0003).
 */
export function createAuth(deps: AuthDeps) {
  const { env, logger, mailer, sms, academic, repository } = deps;

  /**
   * Messages leave in the background: waiting for the mail server would make "this address
   * has an account" measurable from outside, and a slow SMTP server must not stall sign-in.
   * A message that could not be sent is logged; the person asks for a new code.
   */
  const deliver = (sending: Promise<void>, what: string) => {
    void sending.catch((error: unknown) => {
      logger.error({ err: error }, `could not send ${what}`);
    });
  };
  const systemName = async () => (await academic.getSchoolSettings()).systemName;

  const microsoftEnabled =
    env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET && env.MICROSOFT_TENANT_ID;

  return betterAuth({
    appName: DEFAULT_SYSTEM_NAME,
    // The browser only ever talks to the web origin (Vite or Caddy forwards /api), so cookies,
    // OAuth callbacks and the CSRF origin check are all based on it.
    baseURL: env.APP_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    database: prismaAdapter(deps.prisma, { provider: 'mysql' }),
    advanced: {
      // Ids come from Prisma (`@default(cuid())`), like every other table.
      database: { generateId: false },
      // The library switches its origin (CSRF) checks off when NODE_ENV=test; stated
      // explicitly, the tests exercise the same protection as production.
      disableOriginCheck: false,
    },
    telemetry: { enabled: false },
    logger: {
      level: 'warn',
      log(level, message, ...details) {
        logger[level]({ details: details.length > 0 ? details : undefined }, `auth: ${message}`);
      },
    },
    disabledPaths: DISABLED_PATHS,
    // A failed Google or Microsoft sign-in comes back to the sign-in page as ?error=<code>.
    onAPIError: { errorURL: `${env.APP_URL}/dang-nhap` },

    emailAndPassword: {
      enabled: true,
      // An address nobody confirmed could belong to someone else: no session before the code.
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      revokeSessionsOnPasswordReset: true,
      async onExistingUserSignUp({ user }) {
        deliver(
          mailer.send(existingAccountEmail(await systemName(), user.email)),
          'the existing-account notice',
        );
      },
    },
    emailVerification: { sendOnSignIn: true, autoSignInAfterVerification: true },

    user: {
      // Read back with the session; none of them can be set through the library's endpoints.
      additionalFields: {
        role: { type: 'string', input: false, defaultValue: 'nguoi_hoc' },
        code: { type: 'string', required: false, input: false },
        homeClass: { type: 'string', required: false, input: false },
        birthDate: { type: 'date', required: false, input: false },
      },
      // Microsoft: only the school's own tenant (section 8.1). The tenant-specific endpoints
      // already refuse other organisations; checking `tid` again keeps that true even if the
      // token came from somewhere unexpected.
      validateUserInfo({ source }) {
        if (
          source.oauth?.providerId === 'microsoft' &&
          source.oauth.profile?.tid !== env.MICROSOFT_TENANT_ID
        ) {
          return { error: 'tenant_not_allowed' };
        }
        return undefined;
      },
    },

    socialProviders: {
      ...(env.GOOGLE_CLIENT_ID &&
        env.GOOGLE_CLIENT_SECRET && {
          google: {
            clientId: env.GOOGLE_CLIENT_ID,
            clientSecret: env.GOOGLE_CLIENT_SECRET,
            // Shared lab computers: always ask which Google account to use.
            prompt: 'select_account' as const,
          },
        }),
      ...(microsoftEnabled && {
        microsoft: {
          clientId: env.MICROSOFT_CLIENT_ID!,
          clientSecret: env.MICROSOFT_CLIENT_SECRET!,
          tenantId: env.MICROSOFT_TENANT_ID!,
          // Only `openid email profile`: no Graph access, no refresh token.
          disableDefaultScope: true,
          scope: ['openid', 'profile', 'email'],
          disableProfilePhoto: true,
          prompt: 'select_account' as const,
          // Work and school tokens carry no `email_verified` claim. Addresses in the school's
          // own directory are assigned by the school, so they count as verified; without
          // this a Microsoft sign-in could never join an existing account (section 8.1).
          mapProfileToUser: () => ({ emailVerified: true }),
        },
      }),
    },

    databaseHooks: {
      user: {
        create: {
          async before(user) {
            if (!user.email?.endsWith(NO_EMAIL_DOMAIN)) return undefined;
            return { data: { ...user, email: null as unknown as string } };
          },
        },
      },
      session: {
        create: {
          // Runs for every way of signing in, and only for a verified address.
          async after(session) {
            if (env.ADMIN_EMAIL) {
              await repository.promoteAdministrator(session.userId, env.ADMIN_EMAIL);
            }
          },
        },
      },
    },

    plugins: [
      emailOTP({
        overrideDefaultEmailVerification: true,
        expiresIn: EMAIL_CODE_TTL_SECONDS,
        allowedAttempts: MAX_FAILED_ATTEMPTS,
        storeOTP: 'hashed',
        async sendVerificationOTP({ email, otp, type }) {
          const name = await systemName();
          const message =
            type === 'forget-password'
              ? passwordResetEmail(name, email, otp)
              : verificationEmail(name, email, otp);
          deliver(mailer.send(message), `the ${type} code`);
        },
      }),
      phoneNumber({
        expiresIn: SMS_CODE_TTL_SECONDS,
        allowedAttempts: MAX_FAILED_ATTEMPTS,
        requireVerification: true,
        // Numbers are normalised to E.164 before they reach the library.
        phoneNumberValidator: (value) => normalizePhoneNumber(value) === value,
        signUpOnVerification: {
          getTempEmail: (phone) => `${phone.replace('+', '')}${NO_EMAIL_DOMAIN}`,
        },
        async sendOTP({ phoneNumber: to, code }) {
          deliver(sms.send({ to, text: otpSms(await systemName(), code) }), 'the SMS code');
        },
        async sendPasswordResetOTP({ phoneNumber: to, code }) {
          deliver(
            sms.send({ to, text: passwordResetSms(await systemName(), code) }),
            'the SMS password-reset code',
          );
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
