import { meSchema } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { browser, lastCode, TEST_PASSWORD } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);

const PHONE = '+84901234567';
const BINH = { phoneNumber: '0901 234 567', name: 'Trần Thị Bình', password: TEST_PASSWORD };
const MINUTE = 60_000;

beforeEach(() => ctx.reset());
afterAll(() => ctx.close());

const sendOtp = (phoneNumber = BINH.phoneNumber) =>
  browser(app).post('/api/auth/phone-number/send-otp').send({ phoneNumber });
const signUp = (code: string, overrides: Record<string, unknown> = {}) =>
  browser(app)
    .post('/api/phone/sign-up')
    .send({ ...BINH, code, ...overrides });
const signIn = (phoneNumber: string, password: string) =>
  browser(app).post('/api/auth/sign-in/phone-number').send({ phoneNumber, password });
const wrongCode = () => (lastCode(ctx.sms) === '000000' ? '111111' : '000000');

/** Registers BINH and returns nothing; later calls sign in with phone number and password. */
async function register(): Promise<void> {
  await sendOtp().expect(200);
  await signUp(lastCode(ctx.sms)).expect(200);
}

describe('US-06 · one-time code by SMS', () => {
  it('hands the code to the SMS provider for the normalised number', async () => {
    await sendOtp('090.123.4567').expect(200);

    expect(ctx.sms).toHaveLength(1);
    expect(ctx.sms[0]!.to).toBe(PHONE);
    expect(ctx.sms[0]!.text).toMatch(/\b\d{6}\b/);
  });

  it('rejects something that is not a phone number', async () => {
    const res = await sendOtp('12345');
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({
      code: 'INVALID_PHONE_NUMBER',
      message: 'Số điện thoại không hợp lệ.',
    });
    expect(ctx.sms).toHaveLength(0);
  });
});

describe('US-06 · sign up with a phone number', () => {
  it('verifies the number, creates a learner account and signs the user in', async () => {
    await sendOtp().expect(200);
    const client = browser(app);

    const res = await client.post('/api/phone/sign-up').send({ ...BINH, code: lastCode(ctx.sms) });

    expect(res.status).toBe(200);
    const me = meSchema.parse((await client.get('/api/me').expect(200)).body);
    expect(me).toMatchObject({
      name: BINH.name,
      phoneNumber: PHONE,
      email: null,
      role: 'nguoi_hoc',
      hasPassword: true,
    });
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { phoneNumber: PHONE } });
    expect(user).toMatchObject({ phoneNumberVerified: true, email: null });
  });

  it('signs in afterwards with the number, typed any usual way, and the password', async () => {
    await register();
    await signIn('0901234567', BINH.password).expect(200);
    await signIn('+84 901 234 567', BINH.password).expect(200);
  });

  it('answers a wrong password and an unknown number identically', async () => {
    await register();
    const wrongPassword = await signIn(PHONE, 'sai-mat-khau');
    const unknown = await signIn('0912345678', 'sai-mat-khau');

    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.message).toBe('Số điện thoại hoặc mật khẩu không đúng.');
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrongPassword.body);
  });

  it('rejects a wrong code and creates nothing', async () => {
    await sendOtp().expect(200);
    const res = await signUp(wrongCode());

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_OTP');
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it('rejects a code that has expired', async () => {
    await sendOtp().expect(200);
    await ctx.prisma.verification.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

    const res = await signUp(lastCode(ctx.sms));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OTP_EXPIRED');
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it('validates name and password before spending the code', async () => {
    await sendOtp().expect(200);
    const code = lastCode(ctx.sms);

    const res = await signUp(code, { password: '123' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    await signUp(code).expect(200); // the code is still good
  });

  it('does not let a second sign-up change the password of a registered number', async () => {
    await register();
    await sendOtp().expect(200);

    const res = await signUp(lastCode(ctx.sms), { password: 'Matkhau@khac999' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.headers['set-cookie']).toBeUndefined();
    await signIn(PHONE, BINH.password).expect(200);
    await signIn(PHONE, 'Matkhau@khac999').expect(401);
  });

  it('cannot be bypassed through the library endpoint that needs no password', async () => {
    await sendOtp().expect(200);
    const res = await browser(app)
      .post('/api/auth/phone-number/verify')
      .send({ phoneNumber: PHONE, code: lastCode(ctx.sms) });
    expect(res.status).toBe(404);
    expect(await ctx.prisma.user.count()).toBe(0);
  });
});

describe('US-06 · temporary lock after repeated wrong codes', () => {
  it('locks verification for the number after 5 wrong codes within 15 minutes', async () => {
    await sendOtp().expect(200);
    for (let i = 0; i < 5; i++) await signUp(wrongCode()).expect(400);

    // A fresh code does not help while the number is locked.
    await sendOtp().expect(200);
    const res = await signUp(lastCode(ctx.sms));

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.body.error.message).toMatch(/thử lại sau 15 phút/);
    expect(res.headers['retry-after']).toBe('900');
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it('accepts a correct code again after 15 minutes', async () => {
    await sendOtp().expect(200);
    for (let i = 0; i < 5; i++) await signUp(wrongCode()).expect(400);

    ctx.clock.advance(15 * MINUTE);
    await sendOtp().expect(200);
    await signUp(lastCode(ctx.sms)).expect(200);
  });

  it('locks password sign-in for the number after 5 wrong passwords', async () => {
    await register();
    for (let i = 0; i < 5; i++) await signIn(PHONE, 'sai-mat-khau').expect(401);
    await signIn(PHONE, BINH.password).expect(429);
  });
});

describe('US-08 · forgotten password of a phone account', () => {
  const NEW_PASSWORD = 'Matkhau@moi456';

  it('texts a code that sets a new password', async () => {
    await register();
    ctx.sms.length = 0;

    await browser(app)
      .post('/api/auth/phone-number/request-password-reset')
      .send({ phoneNumber: '0901234567' })
      .expect(200);
    expect(ctx.sms).toHaveLength(1);
    expect(ctx.sms[0]!.text).toMatch(/đặt lại mật khẩu/);

    await browser(app)
      .post('/api/auth/phone-number/reset-password')
      .send({ phoneNumber: '0901234567', otp: lastCode(ctx.sms), newPassword: NEW_PASSWORD })
      .expect(200);

    await signIn(PHONE, NEW_PASSWORD).expect(200);
    await signIn(PHONE, BINH.password).expect(401);
  });

  it('answers the same and texts nothing for a number without an account', async () => {
    await register();
    ctx.sms.length = 0;
    const known = await browser(app)
      .post('/api/auth/phone-number/request-password-reset')
      .send({ phoneNumber: PHONE });
    const unknown = await browser(app)
      .post('/api/auth/phone-number/request-password-reset')
      .send({ phoneNumber: '0912345678' });

    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(ctx.sms.map((message) => message.to)).toEqual([PHONE]);
  });
});
