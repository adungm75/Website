import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestContext } from '../../test/context';
import { browser, lastCode, signUpVerified, TEST_PASSWORD } from '../../test/http';
import { createApp } from '../app';

const ADMIN_EMAIL = 'admin@demo.local';
const ctx = createTestContext({ ADMIN_EMAIL });
const app = createApp(ctx.container);

const MINUTE = 60_000;

beforeEach(async () => {
  vi.restoreAllMocks();
  await ctx.reset();
});
afterAll(() => ctx.close());

describe('guessing passwords in parallel', () => {
  it('lets only five wrong passwords through, however many arrive at once', async () => {
    await signUpVerified(app, ctx, { email: 'an@example.com' });

    const answers = await Promise.all(
      Array.from({ length: 12 }, () =>
        browser(app)
          .post('/api/auth/sign-in/email')
          .send({ email: 'an@example.com', password: 'sai-mat-khau-1' }),
      ),
    );

    const statuses = answers.map((answer) => answer.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(7);
  });
});

describe('guessing the e-mail code in parallel', () => {
  it('lets only five wrong codes reach the check, however many arrive at once', async () => {
    await browser(app)
      .post('/api/auth/sign-up/email')
      .send({ name: 'Nguyễn Văn An', email: 'an@example.com', password: TEST_PASSWORD })
      .expect(200);
    const wrong = lastCode(ctx.mail) === '000000' ? '111111' : '000000';

    const answers = await Promise.all(
      Array.from({ length: 12 }, () =>
        browser(app)
          .post('/api/auth/email-otp/verify-email')
          .send({ email: 'an@example.com', otp: wrong }),
      ),
    );

    const statuses = answers.map((answer) => answer.status);
    expect(statuses.filter((status) => status === 429)).toHaveLength(7);
  });
});

describe('asking for codes', () => {
  const askForResetCode = (email: string) =>
    browser(app).post('/api/auth/email-otp/request-password-reset').send({ email });

  it('allows five mails per address in 15 minutes, registered or not', async () => {
    await signUpVerified(app, ctx, { email: 'an@example.com' });
    ctx.clock.advance(15 * MINUTE); // the sign-up itself mailed a code and counted as one
    ctx.mail.length = 0;

    for (const email of ['an@example.com', 'nobody@example.com']) {
      for (let i = 0; i < 5; i++) await askForResetCode(email).expect(200);
      const res = await askForResetCode(email);
      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
    }
    expect(ctx.mail).toHaveLength(5);
  });

  it('frees the address after 15 minutes and does not touch other addresses', async () => {
    for (let i = 0; i < 5; i++) await askForResetCode('an@example.com').expect(200);
    await askForResetCode('an@example.com').expect(429);
    await askForResetCode('binh@example.com').expect(200);

    ctx.clock.advance(15 * MINUTE);
    await askForResetCode('an@example.com').expect(200);
  });

  it('allows five text messages per phone number in 15 minutes', async () => {
    const send = () =>
      browser(app).post('/api/auth/phone-number/send-otp').send({ phoneNumber: '0901234567' });
    for (let i = 0; i < 5; i++) await send().expect(200);

    const res = await send();
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(ctx.sms).toHaveLength(5);
  });

  it('counts sign-ups against the address too, so they cannot flood a mailbox', async () => {
    const signUp = () =>
      browser(app)
        .post('/api/auth/sign-up/email')
        .send({ name: 'Kẻ phá', email: 'an@example.com', password: TEST_PASSWORD });
    for (let i = 0; i < 5; i++) await signUp().expect(200);
    await signUp().expect(429);
    expect(ctx.mail).toHaveLength(5);
  });
});

describe('changing a role', () => {
  it('leaves the role alone when the audit entry cannot be written', async () => {
    const admin = await signUpVerified(app, ctx, { email: ADMIN_EMAIL });
    await signUpVerified(app, ctx, { email: 'an@example.com' });
    const learner = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'an@example.com' } });
    vi.spyOn(ctx.container.audit, 'record').mockRejectedValue(new Error('audit table is gone'));

    await admin
      .patch(`/api/admin/users/${learner.id}/role`)
      .send({ role: 'nguoi_day' })
      .expect(500);

    const after = await ctx.prisma.user.findUniqueOrThrow({ where: { id: learner.id } });
    expect(after.role).toBe('nguoi_hoc');
  });
});

describe('signing up with a phone number', () => {
  it('leaves no half-made account behind when the password cannot be stored', async () => {
    await browser(app)
      .post('/api/auth/phone-number/send-otp')
      .send({ phoneNumber: '0901234567' })
      .expect(200);
    vi.spyOn(ctx.prisma.account, 'upsert').mockRejectedValue(new Error('disk full'));

    await browser(app)
      .post('/api/phone/sign-up')
      .send({
        phoneNumber: '0901234567',
        code: lastCode(ctx.sms),
        name: 'Trần Thị Bình',
        password: TEST_PASSWORD,
      })
      .expect(500);

    expect(await ctx.prisma.user.count({ where: { phoneNumber: '+84901234567' } })).toBe(0);
    expect(await ctx.prisma.session.count()).toBe(0);
  });
});
