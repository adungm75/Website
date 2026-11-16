import type { EmailSignUpInput, Me, PhoneSignUpInput, UpdateProfileInput } from '@app/shared';
import { apiFetch } from '@/lib/api';
import type { ExternalProvider } from './external';

const post = <T = unknown>(path: string, body: unknown) =>
  apiFetch<T>(path, { method: 'POST', body });

/**
 * The account endpoints of the server. Identifiers are sent as typed: the server trims and
 * lower-cases e-mail addresses and turns phone numbers into E.164.
 */
export const authApi = {
  signInWithEmail: (email: string, password: string) =>
    post('/auth/sign-in/email', { email, password }),
  signInWithPhone: (phoneNumber: string, password: string) =>
    post('/auth/sign-in/phone-number', { phoneNumber, password }),

  signUpWithEmail: (input: EmailSignUpInput) => post('/auth/sign-up/email', input),
  verifyEmail: (email: string, otp: string) => post('/auth/email-otp/verify-email', { email, otp }),
  resendEmailCode: (email: string) =>
    post('/auth/email-otp/send-verification-otp', { email, type: 'email-verification' }),

  sendPhoneCode: (phoneNumber: string) => post('/auth/phone-number/send-otp', { phoneNumber }),
  signUpWithPhone: (input: PhoneSignUpInput) => post('/phone/sign-up', input),

  requestEmailReset: (email: string) => post('/auth/email-otp/request-password-reset', { email }),
  resetPasswordByEmail: (email: string, otp: string, password: string) =>
    post('/auth/email-otp/reset-password', { email, otp, password }),
  requestPhoneReset: (phoneNumber: string) =>
    post('/auth/phone-number/request-password-reset', { phoneNumber }),
  resetPasswordByPhone: (phoneNumber: string, otp: string, newPassword: string) =>
    post('/auth/phone-number/reset-password', { phoneNumber, otp, newPassword }),

  /** Answers the address at Google or Microsoft the browser has to open. */
  startExternal: (provider: ExternalProvider, callbackURL: string, purpose: 'sign-in' | 'link') =>
    post<{ url: string }>(purpose === 'link' ? '/auth/link-social' : '/auth/sign-in/social', {
      provider,
      callbackURL,
    }),

  changePassword: (currentPassword: string, newPassword: string) =>
    post('/auth/change-password', { currentPassword, newPassword, revokeOtherSessions: true }),
  signOut: () => post('/auth/sign-out', {}),

  updateProfile: (changes: UpdateProfileInput) =>
    apiFetch<Me>('/me', { method: 'PATCH', body: changes }),
};

/** People type either; an address always contains "@". */
export const isEmail = (identifier: string) => identifier.includes('@');
