import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { browser, lastCode, signUpVerified, TEST_PASSWORD } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);

const AN = { name: 'Nguyễn Văn An', email: 'an@example.com', password: TEST_PASSWORD };
const NEW_PASSWORD = 'Matkhau@moi456';
const MINUTE = 60_000;

beforeEach(async () => {
  await ctx.reset();
  await signUpVerified(app, ctx, AN);
  ctx.mail.length = 0;
});
afterAll(() => ctx.close());

const signIn = (email: string, password: string) =>
  browser(app).post('/api/auth/sign-in/email').send({ email, password });
const requestReset = (email: string) =>
  browser(app).post('/api/auth/email-otp/request-password-reset').send({ email });
const reset = (otp: string, password = NEW_PASSWORD) =>
  browser(app).post('/api/auth/email-otp/reset-password').send({ email: AN.email, otp, password });

describe('US-08 · forgotten password', () => {
  it('mails a code that sets a new password', async () => {
    await requestReset(AN.email).expect(200);
    expect(ctx.mail).toHaveLength(1);
    expect(ctx.mail[0]!.to).toBe(AN.email);
    expect(ctx.mail[0]!.subject).toMatch(/đặt lại mật khẩu/i);

    await reset(lastCode(ctx.mail)).expect(200);

    await signIn(AN.email, NEW_PASSWORD).expect(200);
    await signIn(AN.email, AN.password).expect(401);
  });

  it('accepts a code only once', async () => {
    await requestReset(AN.email).expect(200);
    const code = lastCode(ctx.mail);
    await reset(code).expect(200);

    const again = await reset(code, 'Matkhau@lan2xyz');

    expect(again.status).toBe(400);
    await signIn(AN.email, NEW_PASSWORD).expect(200);
  });

  it('rejects a code that has expired', async () => {
    await requestReset(AN.email).expect(200);
    await ctx.prisma.verification.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

    const res = await reset(lastCode(ctx.mail));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OTP_EXPIRED');
    await signIn(AN.email, AN.password).expect(200);
  });

  it('answers exactly the same for an address that is not registered', async () => {
    const known = await requestReset(AN.email);
    const unknown = await requestReset('khong-co@example.com');

    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(ctx.mail.map((message) => message.to)).toEqual([AN.email]);
  });

  it('signs every device out when the password is reset', async () => {
    const oldDevice = browser(app);
    await oldDevice.post('/api/auth/sign-in/email').send(AN).expect(200);
    await requestReset(AN.email).expect(200);

    await reset(lastCode(ctx.mail)).expect(200);

    await oldDevice.get('/api/me').expect(401);
  });
});

describe('US-08 · temporary lock after repeated failures', () => {
  const failSignIn = async (times: number) => {
    for (let i = 0; i < times; i++) await signIn(AN.email, 'sai-mat-khau').expect(401);
  };

  it('refuses further sign-ins after 5 wrong passwords within 15 minutes', async () => {
    await failSignIn(5);

    const res = await signIn(AN.email, AN.password); // even the right password is refused

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.body.error.message).toMatch(/thử lại sau 15 phút/);
    expect(res.headers['retry-after']).toBe('900');
  });

  it('lets the account in again once 15 minutes have passed', async () => {
    await failSignIn(5);
    ctx.clock.advance(15 * MINUTE);
    await signIn(AN.email, AN.password).expect(200);
  });

  it('does not lock an account that signs in correctly in between', async () => {
    await failSignIn(4);
    await signIn(AN.email, AN.password).expect(200);
    await failSignIn(4);
    await signIn(AN.email, AN.password).expect(200);
  });

  it('counts per account, whatever the spelling of the address', async () => {
    for (let i = 0; i < 5; i++) await signIn(' AN@Example.com', 'sai-mat-khau');
    await signIn(AN.email, AN.password).expect(429);
    // Another account is not affected.
    await signUpVerified(app, ctx, { email: 'binh@example.com' });
    await signIn('binh@example.com', TEST_PASSWORD).expect(200);
  });

  it('refuses further codes after 5 wrong codes for the same address', async () => {
    await requestReset(AN.email).expect(200);
    const code = lastCode(ctx.mail);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++)
      await reset(wrong).expect((res) => expect(res.status).not.toBe(200));

    const res = await reset(code);

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    await signIn(AN.email, AN.password).expect(200); // the password was not changed
  });
});
