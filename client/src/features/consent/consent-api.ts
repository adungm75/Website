import { CONSENT_VERSION, type ConsentStatus } from '@app/shared';
import { apiFetch } from '@/lib/api';

export const CONSENT_KEY = ['consent'] as const;

/** `POST /api/me/consent` with the version of the text shown (US-40). */
export const agreeToProctoring = () =>
  apiFetch<ConsentStatus>('/me/consent', { method: 'POST', body: { version: CONSENT_VERSION } });
