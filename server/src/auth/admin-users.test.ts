import { adminUserListSchema, adminUserSchema } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { browser, signUpVerified, TEST_PASSWORD, type Browser } from '../../test/http';
import { createApp } from '../app';

const ADMIN_EMAIL = 'admin@demo.local';
const ctx = createTestContext({ ADMIN_EMAIL });
const app = createApp(ctx.container);

let admin: Browser;
let learner: Browser;
let learnerId: string;

beforeEach(async () => {
  await ctx.reset();
  admin = await signUpVerified(app, ctx, { email: ADMIN_EMAIL, name: 'Quản Trị Viên' });
  learner = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  learnerId = (await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'an@example.com' } })).id;
});
afterAll(() => ctx.close());

const roleOf = async (email: string) =>
  (await ctx.prisma.user.findUniqueOrThrow({ where: { email } })).role;

describe('US-09 · who is an administrator', () => {
  it('makes the verified owner of ADMIN_EMAIL an administrator', async () => {
    expect((await admin.get('/api/me').expect(200)).body.role).toBe('quan_tri');
  });

  it('keeps every other new account a learner', async () => {
    expect((await learner.get('/api/me').expect(200)).body.role).toBe('nguoi_hoc');
  });

  it('gives nothing to someone who signs up with ADMIN_EMAIL but cannot verify it', async () => {
    await ctx.reset();
    await browser(app)
      .post('/api/auth/sign-up/email')
      .send({ name: 'Kẻ mạo danh', email: 'Admin@Demo.Local', password: TEST_PASSWORD })
      .expect(200);
    expect(await roleOf(ADMIN_EMAIL)).toBe('nguoi_hoc');
  });
});

describe('US-09 · GET /api/admin/users', () => {
  it('answers 401 without a session and 403 to learners and teachers', async () => {
    await browser(app).get('/api/admin/users').expect(401);
    await learner.get('/api/admin/users').expect(403);

    await ctx.prisma.user.update({ where: { id: learnerId }, data: { role: 'nguoi_day' } });
    await learner.get('/api/admin/users').expect(403);
  });

  it('lists accounts, newest first, without anything secret', async () => {
    const res = await admin.get('/api/admin/users').expect(200);
    const list = adminUserListSchema.parse(res.body);

    expect(list).toMatchObject({ total: 2, page: 1, pageSize: 20 });
    expect(list.items.map((user) => user.email)).toEqual(['an@example.com', ADMIN_EMAIL]);
    expect(Object.keys(res.body.items[0]).sort()).toEqual(
      Object.keys(adminUserSchema.shape).sort(),
    );
  });

  it('searches by name, e-mail or code and filters by role', async () => {
    await ctx.prisma.user.update({ where: { id: learnerId }, data: { code: '2310001' } });

    const emails = async (query: Record<string, string>) =>
      adminUserListSchema
        .parse((await admin.get('/api/admin/users').query(query).expect(200)).body)
        .items.map((user) => user.email);

    expect(await emails({ q: 'Văn An' })).toEqual(['an@example.com']);
    expect(await emails({ q: 'an@example' })).toEqual(['an@example.com']);
    expect(await emails({ q: '2310001' })).toEqual(['an@example.com']);
    expect(await emails({ role: 'quan_tri' })).toEqual([ADMIN_EMAIL]);
    expect(await emails({ q: 'không có ai' })).toEqual([]);
  });

  it('pages the list', async () => {
    const res = await admin.get('/api/admin/users').query({ page: 2, pageSize: 1 }).expect(200);
    const list = adminUserListSchema.parse(res.body);
    expect(list).toMatchObject({ total: 2, page: 2, pageSize: 1 });
    expect(list.items.map((user) => user.email)).toEqual([ADMIN_EMAIL]);
  });

  it('rejects a page size it does not serve', async () => {
    await admin.get('/api/admin/users').query({ pageSize: 1000 }).expect(400);
  });
});

describe('US-09 · PATCH /api/admin/users/:id/role', () => {
  const setRole = (client: Browser, id: string, role: string) =>
    client.patch(`/api/admin/users/${id}/role`).send({ role });

  it('grants the teacher role and records who did it in the audit log', async () => {
    const res = await setRole(admin, learnerId, 'nguoi_day');

    expect(res.status).toBe(200);
    expect(adminUserSchema.parse(res.body).role).toBe('nguoi_day');
    // The account now passes the teacher check on its very next request.
    expect((await learner.get('/api/me').expect(200)).body.role).toBe('nguoi_day');

    const adminId = (await ctx.prisma.user.findUniqueOrThrow({ where: { email: ADMIN_EMAIL } })).id;
    const log = await ctx.prisma.auditLog.findMany();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      actorId: adminId,
      action: 'user.role.change',
      entity: 'user',
      entityId: learnerId,
      details: { from: 'nguoi_hoc', to: 'nguoi_day' },
      at: ctx.clock.now(),
    });
  });

  it('withdraws the teacher role again', async () => {
    await setRole(admin, learnerId, 'nguoi_day').expect(200);
    await setRole(admin, learnerId, 'nguoi_hoc').expect(200);

    expect(await roleOf('an@example.com')).toBe('nguoi_hoc');
    const log = await ctx.prisma.auditLog.findMany({ orderBy: { id: 'asc' } });
    expect(log.map((entry) => entry.details)).toEqual(
      expect.arrayContaining([
        { from: 'nguoi_hoc', to: 'nguoi_day' },
        { from: 'nguoi_day', to: 'nguoi_hoc' },
      ]),
    );
  });

  it('records nothing when the role does not change', async () => {
    await setRole(admin, learnerId, 'nguoi_hoc').expect(200);
    expect(await ctx.prisma.auditLog.count()).toBe(0);
  });

  it('cannot hand out the administrator role', async () => {
    const res = await setRole(admin, learnerId, 'quan_tri');
    expect(res.status).toBe(400);
    expect(await roleOf('an@example.com')).toBe('nguoi_hoc');
  });

  it('cannot change the role of an administrator, not even its own', async () => {
    const adminId = (await ctx.prisma.user.findUniqueOrThrow({ where: { email: ADMIN_EMAIL } })).id;
    const res = await setRole(admin, adminId, 'nguoi_hoc');

    expect(res.status).toBe(403);
    expect(res.body.error.message).toBe('Không đổi được vai trò của quản trị viên.');
    expect(await roleOf(ADMIN_EMAIL)).toBe('quan_tri');
  });

  it('answers 404 for an account that does not exist', async () => {
    const res = await setRole(admin, 'khong-co', 'nguoi_day');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('is closed to learners, teachers and visitors', async () => {
    await setRole(browser(app), learnerId, 'nguoi_day').expect(401);
    await setRole(learner, learnerId, 'nguoi_day').expect(403);
    expect(await roleOf('an@example.com')).toBe('nguoi_hoc');
    expect(await ctx.prisma.auditLog.count()).toBe(0);
  });
});
