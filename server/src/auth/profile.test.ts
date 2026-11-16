import { meSchema, publicConfigSchema } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { browser, signUpVerified, TEST_PASSWORD, type Browser } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext({
  GOOGLE_CLIENT_ID: 'google-client-id',
  GOOGLE_CLIENT_SECRET: 'google-client-secret',
});
const app = createApp(ctx.container);

const AN = { name: 'Nguyễn Văn An', email: 'an@example.com', password: TEST_PASSWORD };
let an: Browser;

beforeEach(async () => {
  await ctx.reset();
  an = await signUpVerified(app, ctx, AN);
});
afterAll(() => ctx.close());

const me = async (client: Browser) =>
  meSchema.parse((await client.get('/api/me').expect(200)).body);
const setSchoolType = (schoolType: 'dai_hoc' | 'pho_thong') =>
  ctx.prisma.schoolConfig.create({ data: { schoolName: 'Trường mẫu', schoolType } });

describe('US-10 · GET /api/me', () => {
  it('returns the profile of the signed-in user and is never cached', async () => {
    const res = await an.get('/api/me').expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(meSchema.parse(res.body)).toMatchObject({
      name: AN.name,
      email: AN.email,
      phoneNumber: null,
      role: 'nguoi_hoc',
      code: null,
      homeClass: null,
      birthDate: null,
      needsBirthDate: false,
    });
  });
});

describe('US-10 · PATCH /api/me', () => {
  it('changes name, birth date and code', async () => {
    const res = await an
      .patch('/api/me')
      .send({ name: '  Nguyễn Văn Ân ', birthDate: '2005-03-09', code: '2310001' });

    expect(res.status).toBe(200);
    expect(meSchema.parse(res.body)).toMatchObject({
      name: 'Nguyễn Văn Ân',
      birthDate: '2005-03-09',
      code: '2310001',
    });
    expect(await me(an)).toMatchObject({ name: 'Nguyễn Văn Ân', birthDate: '2005-03-09' });
    // A calendar day is stored as UTC midnight, whatever the time zone of the server.
    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { email: AN.email } });
    expect(row.birthDate?.toISOString()).toBe('2005-03-09T00:00:00.000Z');
  });

  it('changes only the fields that are sent', async () => {
    await an.patch('/api/me').send({ birthDate: '2005-03-09', code: '2310001' }).expect(200);
    await an.patch('/api/me').send({ name: 'Tên Mới' }).expect(200);
    expect(await me(an)).toMatchObject({
      name: 'Tên Mới',
      birthDate: '2005-03-09',
      code: '2310001',
    });
  });

  it('clears the code when it is sent empty', async () => {
    await an.patch('/api/me').send({ code: '2310001' }).expect(200);
    await an.patch('/api/me').send({ code: '' }).expect(200);
    expect((await me(an)).code).toBeNull();
  });

  it.each([
    ['an empty name', { name: '  ' }, 'name'],
    ['a day that does not exist', { birthDate: '2005-02-30' }, 'birthDate'],
    ['a birth date in the future', { birthDate: '2027-01-01' }, 'birthDate'],
    ['a birth date before 1900', { birthDate: '1899-12-31' }, 'birthDate'],
    ['a code with spaces', { code: '23 10001' }, 'code'],
  ])('rejects %s and names the field', async (_case, body, field) => {
    const res = await an.patch('/api/me').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual([{ path: field, message: expect.any(String) }]);
  });

  it('refuses a code that belongs to another account', async () => {
    const binh = await signUpVerified(app, ctx, { email: 'binh@example.com' });
    await binh.patch('/api/me').send({ code: '2310001' }).expect(200);

    const res = await an.patch('/api/me').send({ code: '2310001' });

    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({
      code: 'CONFLICT',
      message: 'Mã số này đã được dùng cho một tài khoản khác.',
    });
    await binh.patch('/api/me').send({ code: '2310001', name: 'Bình' }).expect(200); // own code
  });

  it('cannot change role, e-mail or home class', async () => {
    await an
      .patch('/api/me')
      .send({ name: 'An', role: 'quan_tri', email: 'khac@example.com', homeClass: '23KTMT2' })
      .expect(200);
    expect(await me(an)).toMatchObject({ role: 'nguoi_hoc', email: AN.email, homeClass: null });
  });

  it('answers 401 without a session', async () => {
    await browser(app).patch('/api/me').send({ name: 'Ai đó' }).expect(401);
  });

  it('cannot be bypassed through the library endpoint for profile changes', async () => {
    await an.post('/api/auth/update-user').send({ name: 'Qua cửa sau' }).expect(404);
    expect((await me(an)).name).toBe(AN.name);
  });
});

describe('US-10 · change password', () => {
  const NEW_PASSWORD = 'Matkhau@moi456';
  const signIn = (password: string) =>
    browser(app).post('/api/auth/sign-in/email').send({ email: AN.email, password });

  it('sets a new password when the current one is right and signs other devices out', async () => {
    const otherDevice = browser(app);
    await otherDevice.post('/api/auth/sign-in/email').send(AN).expect(200);

    await an
      .post('/api/auth/change-password')
      .send({ currentPassword: AN.password, newPassword: NEW_PASSWORD, revokeOtherSessions: true })
      .expect(200);

    await signIn(NEW_PASSWORD).expect(200);
    await signIn(AN.password).expect(401);
    await an.get('/api/me').expect(200);
    await otherDevice.get('/api/me').expect(401);
  });

  it('refuses when the current password is wrong', async () => {
    const res = await an
      .post('/api/auth/change-password')
      .send({ currentPassword: 'sai-mat-khau', newPassword: NEW_PASSWORD });

    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({
      code: 'INVALID_PASSWORD',
      message: 'Mật khẩu hiện tại không đúng.',
    });
    await signIn(AN.password).expect(200);
  });

  it('refuses a new password that is too short', async () => {
    const res = await an
      .post('/api/auth/change-password')
      .send({ currentPassword: AN.password, newPassword: '1234567' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PASSWORD_TOO_SHORT');
  });
});

describe('US-11 · GET /api/config', () => {
  it('tells a visitor the school type, system name and sign-in methods', async () => {
    await setSchoolType('pho_thong');
    const res = await browser(app).get('/api/config').expect(200);

    expect(publicConfigSchema.parse(res.body)).toEqual({
      schoolType: 'pho_thong',
      schoolName: 'Trường mẫu',
      systemName: 'Thi trắc nghiệm',
      signInMethods: ['google', 'email', 'phone'],
      devLogin: false,
    });
  });

  it('contains nothing sensitive', async () => {
    const res = await browser(app).get('/api/config').expect(200);
    expect(Object.keys(res.body).sort()).toEqual(Object.keys(publicConfigSchema.shape).sort());
    expect(JSON.stringify(res.body)).not.toMatch(/google-client/);
  });

  it('answers with university defaults before the database has been seeded', async () => {
    const config = publicConfigSchema.parse((await browser(app).get('/api/config')).body);
    expect(config).toMatchObject({
      schoolType: 'dai_hoc',
      schoolName: null,
      systemName: 'Thi trắc nghiệm',
    });
  });

  it('announces the quick sign-in page in development only', async () => {
    const devLogin = async (env: Record<string, string>) => {
      const other = createTestContext(env);
      try {
        const res = await browser(createApp(other.container), env.APP_URL).get('/api/config');
        return publicConfigSchema.parse(res.body).devLogin;
      } finally {
        await other.close();
      }
    };
    expect(await devLogin({ NODE_ENV: 'development' })).toBe(true);
    expect(
      await devLogin({
        NODE_ENV: 'production',
        APP_URL: 'https://thi.example.edu.vn',
        BETTER_AUTH_SECRET: 'x7Kq2mVz9LpR4tYw8NbC1dFg6HjS3aUe',
      }),
    ).toBe(false);
  });
});

describe('US-11 · birth date at a high school', () => {
  it('asks a learner without a birth date for it, until it is given', async () => {
    await setSchoolType('pho_thong');
    expect((await me(an)).needsBirthDate).toBe(true);

    const res = await an.patch('/api/me').send({ birthDate: '2011-05-20' }).expect(200);

    expect(meSchema.parse(res.body).needsBirthDate).toBe(false);
    expect((await me(an)).needsBirthDate).toBe(false);
  });

  it('does not ask teachers', async () => {
    await setSchoolType('pho_thong');
    await ctx.prisma.user.update({ where: { email: AN.email }, data: { role: 'nguoi_day' } });
    expect((await me(an)).needsBirthDate).toBe(false);
  });

  it('does not ask anyone at a university', async () => {
    await setSchoolType('dai_hoc');
    expect((await me(an)).needsBirthDate).toBe(false);
  });
});
