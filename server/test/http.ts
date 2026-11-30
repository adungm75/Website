import { CONSENT_VERSION } from '@app/shared';
import type { Express } from 'express';
import request from 'supertest';
import type { TestContext } from './context';

/** The origin of the web app in tests (the default APP_URL). */
export const APP_ORIGIN = 'http://localhost:5173';

export type Browser = ReturnType<typeof browser>;

/**
 * A browser-like HTTP client: it keeps cookies between calls and sends the page origin with
 * every request, which the sign-in endpoints check as their CSRF protection.
 */
export function browser(app: Express, origin = APP_ORIGIN) {
  const agent = request.agent(app);
  agent.set('Origin', origin);
  return agent;
}

/** The 6-digit code in the most recent e-mail or text message. */
export function lastCode(outbox: readonly { text: string }[]): string {
  const code = outbox.at(-1)?.text.match(/\b\d{6}\b/)?.[0];
  if (!code) throw new Error('The last message contains no 6-digit code.');
  return code;
}

export interface TestAccount {
  name?: string;
  email: string;
  password?: string;
}

export const TEST_PASSWORD = 'Matkhau@123';

/** Signs up with e-mail and password and confirms the mailed code; the client ends signed in. */
export async function signUpVerified(
  app: Express,
  ctx: TestContext,
  account: TestAccount,
): Promise<Browser> {
  const client = browser(app);
  await client
    .post('/api/auth/sign-up/email')
    .send({ name: 'Nguyễn Văn An', password: TEST_PASSWORD, ...account })
    .expect(200);
  await client
    .post('/api/auth/email-otp/verify-email')
    .send({ email: account.email, otp: lastCode(ctx.mail) })
    .expect(200);
  return client;
}

/** The learner agrees to proctoring (US-40), as before any proctored exam. */
export async function agreeToProctoring(client: Browser): Promise<void> {
  await client.post('/api/me/consent').send({ version: CONSENT_VERSION }).expect(200);
}
