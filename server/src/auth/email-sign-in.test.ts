import { apiErrorSchema, meSchema } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { browser, lastCode, signUpVerified, TEST_PASSWORD } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);

const AN = { name: 'Nguyễn Văn An', email: 'an@example.com', password: TEST_PASSWORD };

beforeEach(() => ctx.reset());
afterAll(() => ctx.close());

const signUp = (body: Record<string, unknown> = AN) =>
  browser(app).post('/api/auth/sign-up/email').send(body);
const signIn = (email: string, password: string) =>
  browser(app).post('/api/auth/sign-in/email').send({ email, password });

/** `Set-Cookie` lines of a response. */
const cookiesOf = (res: { headers: Record<string, unknown> }): string[] =>
  (res.headers['set-cookie'] as string[] | undefined) ?? [];
const sessionCookie = (res: { headers: Record<string, unknown> }) =>
  cookiesOf(res).find((cookie) => cookie.includes('session_token='));

describe('US-05 · sign up with e-mail and password', () => {
  it('creates a learner account and mails a verification code to that address', async () => {
    const res = await signUp();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: true });
    expect(sessionCookie(res)).toBeUndefined();

    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: AN.email } });
    expect(user).toMatchObject({ name: AN.name, role: 'nguoi_hoc', emailVerified: false });

    expect(ctx.mail).toHaveLength(1);
    expect(ctx.mail[0]!.to).toBe(AN.email);
    expect(ctx.mail[0]!.subject).toMatch(/mã xác minh/i);
    expect(ctx.mail[0]!.text).toMatch(/\b\d{6}\b/);
  });

  it('stores only a hash of the password', async () => {
    await signUp();
    const accounts = await ctx.prisma.account.findMany();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]!.providerId).toBe('credential');
    expect(accounts[0]!.password).toBeTruthy();
    expect(accounts[0]!.password).not.toContain(AN.password);
    // The verification code is not readable from the database either.
    const verification = await ctx.prisma.verification.findFirstOrThrow();
    expect(verification.value).not.toContain(lastCode(ctx.mail));
  });

  it('ignores a role sent by the client', async () => {
    await signUp({ ...AN, role: 'quan_tri' });
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: AN.email } });
    expect(user.role).toBe('nguoi_hoc');
  });

  it.each([
    ['a short password', { ...AN, password: '1234567' }, 'password'],
    ['a malformed address', { ...AN, email: 'khong-phai-email' }, 'email'],
    ['an empty name', { ...AN, name: '   ' }, 'name'],
  ])('rejects %s and names the field in Vietnamese', async (_case, body, field) => {
    const res = await signUp(body);
    expect(res.status).toBe(400);
    const { error } = apiErrorSchema.parse(res.body);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details).toEqual([{ path: field, message: expect.any(String) }]);
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it('answers the same way for an address that already has a verified account', async () => {
    await signUpVerified(app, ctx, AN);
    ctx.mail.length = 0;

    const res = await signUp({ ...AN, name: 'Kẻ mạo danh', password: 'Matkhau@khac1' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: true });
    expect(await ctx.prisma.user.count()).toBe(1);
    // The owner keeps name and password, and is told that someone tried.
    await signIn(AN.email, AN.password).expect(200);
    await signIn(AN.email, 'Matkhau@khac1').expect(401);
    expect(ctx.mail).toHaveLength(1);
    expect(ctx.mail[0]!.to).toBe(AN.email);
    expect(ctx.mail[0]!.text).not.toMatch(/\b\d{6}\b/);
  });

  it('lets a later sign-up replace the password of an account that was never verified', async () => {
    // Someone else typed this address first and could not confirm it.
    await signUp({ ...AN, name: 'Người lạ', password: 'Matkhau@nguoila1' });
    // The real owner signs up and confirms the code from the mailbox, in the same browser.
    const owner = browser(app);
    await owner.post('/api/auth/sign-up/email').send(AN).expect(200);
    await owner
      .post('/api/auth/email-otp/verify-email')
      .send({ email: AN.email, otp: lastCode(ctx.mail) })
      .expect(200);

    expect(await ctx.prisma.user.count()).toBe(1);
    await signIn(AN.email, AN.password).expect(200);
    await signIn(AN.email, 'Matkhau@nguoila1').expect(401);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: AN.email } });
    expect(user.name).toBe(AN.name);
  });

  it("never lets a sign-up made after the owner's put its password on the account", async () => {
    // The owner signs up first; someone who knows the address signs up right after, which mails
    // the owner a fresh code.
    const owner = browser(app);
    await owner.post('/api/auth/sign-up/email').send(AN).expect(200);
    await signUp({ ...AN, name: 'Người lạ', password: 'Matkhau@nguoila1' }).expect(200);
    // Nothing of the second sign-up reaches the account before a code is confirmed.
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { email: AN.email } })).name).toBe(
      AN.name,
    );

    await owner
      .post('/api/auth/email-otp/verify-email')
      .send({ email: AN.email, otp: lastCode(ctx.mail) })
      .expect(200);
    await signIn(AN.email, AN.password).expect(200);
    await signIn(AN.email, 'Matkhau@nguoila1').expect(401);
  });

  it('keeps no password nobody can vouch for once every sign-up has expired', async () => {
    // Someone signs up first with the owner's address; the row gets that person's password.
    await signUp({ ...AN, name: 'Người lạ', password: 'Matkhau@nguoila1' }).expect(200);
    const owner = browser(app);
    await owner.post('/api/auth/sign-up/email').send(AN).expect(200);
    // The owner reads the mail a day later and asks for a fresh code.
    ctx.clock.advance(25 * 60 * 60 * 1000);
    await owner
      .post('/api/auth/email-otp/send-verification-otp')
      .send({ email: AN.email, type: 'email-verification' })
      .expect(200);
    await owner
      .post('/api/auth/email-otp/verify-email')
      .send({ email: AN.email, otp: lastCode(ctx.mail) })
      .expect(200);

    await owner.get('/api/me').expect(200);
    await signIn(AN.email, 'Matkhau@nguoila1').expect(401);
  });

  it('keeps the password when a fresh code is asked for the same day', async () => {
    const owner = browser(app);
    await owner.post('/api/auth/sign-up/email').send(AN).expect(200);
    ctx.clock.advance(60 * 60 * 1000);
    await owner
      .post('/api/auth/email-otp/send-verification-otp')
      .send({ email: AN.email, type: 'email-verification' })
      .expect(200);
    await owner
      .post('/api/auth/email-otp/verify-email')
      .send({ email: AN.email, otp: lastCode(ctx.mail) })
      .expect(200);
    await signIn(AN.email, AN.password).expect(200);
  });

  it('keeps no contested password when the code is confirmed in another browser', async () => {
    await signUp({ ...AN, name: 'Người lạ', password: 'Matkhau@nguoila1' }).expect(200);
    await signUp(AN).expect(200);
    const elsewhere = browser(app);
    await elsewhere
      .post('/api/auth/email-otp/verify-email')
      .send({ email: AN.email, otp: lastCode(ctx.mail) })
      .expect(200);

    // Signed in by the code; neither password opens the account.
    await elsewhere.get('/api/me').expect(200);
    await signIn(AN.email, AN.password).expect(401);
    await signIn(AN.email, 'Matkhau@nguoila1').expect(401);
  });
});

describe('US-05 · verify the e-mail address', () => {
  beforeEach(async () => {
    await signUp().expect(200);
  });

  const verify = (otp: string) =>
    browser(app).post('/api/auth/email-otp/verify-email').send({ email: AN.email, otp });

  it('marks the address verified and signs the user in when the code is right', async () => {
    const client = browser(app);
    const res = await client
      .post('/api/auth/email-otp/verify-email')
      .send({ email: AN.email, otp: lastCode(ctx.mail) });

    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toBeDefined();
    const me = meSchema.parse((await client.get('/api/me').expect(200)).body);
    expect(me).toMatchObject({
      name: AN.name,
      email: AN.email,
      emailVerified: true,
      role: 'nguoi_hoc',
      hasPassword: true,
      linkedProviders: [],
    });
  });

  it('rejects a wrong code with a Vietnamese message', async () => {
    const wrong = lastCode(ctx.mail) === '000000' ? '111111' : '000000';
    const res = await verify(wrong);

    expect(res.status).toBe(400);
    expect(apiErrorSchema.parse(res.body).error).toEqual({
      code: 'INVALID_OTP',
      message: 'Mã không đúng. Vui lòng kiểm tra lại.',
    });
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: AN.email } });
    expect(user.emailVerified).toBe(false);
  });

  it('rejects a code that has expired', async () => {
    await ctx.prisma.verification.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await verify(lastCode(ctx.mail));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OTP_EXPIRED');
    expect(res.body.error.message).toMatch(/hết hạn/);
  });

  it('refuses to sign in before verification and mails a fresh code', async () => {
    const res = await signIn(AN.email, AN.password);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect(sessionCookie(res)).toBeUndefined();
    expect(ctx.mail).toHaveLength(2);
    await verify(lastCode(ctx.mail)).expect(200);
  });

  it('sends a new code on request', async () => {
    await browser(app)
      .post('/api/auth/email-otp/send-verification-otp')
      .send({ email: AN.email, type: 'email-verification' })
      .expect(200);
    expect(ctx.mail).toHaveLength(2);
    await verify(lastCode(ctx.mail)).expect(200);
  });
});

describe('US-05 · sign in', () => {
  beforeEach(async () => {
    await signUpVerified(app, ctx, AN);
  });

  it('opens a session in an httpOnly, SameSite=Lax cookie', async () => {
    const client = browser(app);
    const res = await client.post('/api/auth/sign-in/email').send(AN);

    expect(res.status).toBe(200);
    const cookie = sessionCookie(res)!;
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*SameSite=Lax/i);
    expect(cookie).not.toMatch(/;\s*Secure/i); // plain HTTP in development
    await client.get('/api/me').expect(200);
  });

  it('adds Secure to the cookie when the app is served over HTTPS', async () => {
    const https = createTestContext({ APP_URL: 'https://thi.example.edu.vn' });
    try {
      const res = await browser(createApp(https.container), 'https://thi.example.edu.vn')
        .post('/api/auth/sign-in/email')
        .send(AN);
      expect(res.status).toBe(200);
      expect(sessionCookie(res)).toMatch(/;\s*Secure/i);
    } finally {
      await https.close();
    }
  });

  it('answers a wrong password and an unknown address identically', async () => {
    const wrongPassword = await signIn(AN.email, 'sai-mat-khau');
    const unknown = await signIn('khong-co@example.com', 'sai-mat-khau');

    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body).toEqual({
      error: { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Email hoặc mật khẩu không đúng.' },
    });
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrongPassword.body);
    expect(sessionCookie(wrongPassword)).toBeUndefined();
  });

  it('answers 401 on /api/me without a session', async () => {
    const res = await browser(app).get('/api/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('refuses a state-changing call that comes from another site (CSRF)', async () => {
    const client = browser(app);
    await client.post('/api/auth/sign-in/email').send(AN).expect(200);

    const res = await client
      .post('/api/auth/sign-out')
      .set('Origin', 'https://evil.example')
      .send({});

    expect(res.status).toBe(403);
    await client.get('/api/me').expect(200); // still signed in
  });

  it('US-10 · sign-out revokes the session', async () => {
    const client = browser(app);
    await client.post('/api/auth/sign-in/email').send(AN).expect(200);
    const before = await ctx.prisma.session.count();

    await client.post('/api/auth/sign-out').send({}).expect(200);

    expect(await ctx.prisma.session.count()).toBe(before - 1);
    await client.get('/api/me').expect(401);
  });

  it('never leaves through an /api/auth path that is switched off', async () => {
    // Password-less sign-in would create accounts without a password.
    const res = await browser(app)
      .post('/api/auth/sign-in/email-otp')
      .send({ email: AN.email, otp: '123456' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
