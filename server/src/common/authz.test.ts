import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createAuthz, currentUser, type SessionUser } from './authz';
import { createErrorHandler } from './error-middleware';
import { createLogger } from './logger';

const user = (role: SessionUser['role']): SessionUser => ({
  id: `id-${role}`,
  name: 'Người dùng',
  email: `${role}@example.com`,
  emailVerified: true,
  phoneNumber: null,
  role,
  code: null,
  homeClass: null,
  birthDate: null,
});

/** A tiny app whose "session" is whatever role the `x-test-role` header names. */
function createTestApp() {
  const authz = createAuthz(async (headers) => {
    const role = headers.get('x-test-role') as SessionUser['role'] | null;
    return role ? user(role) : null;
  });
  const app = express();
  app.get('/any', authz.requireAuth, (_req, res) => res.json({ id: currentUser(res).id }));
  app.get('/staff', ...authz.requireRole('nguoi_day', 'quan_tri'), (_req, res) =>
    res.json({ ok: true }),
  );
  app.get('/admin', ...authz.requireRole('quan_tri'), (_req, res) => res.json({ ok: true }));
  app.use(createErrorHandler(createLogger({ NODE_ENV: 'test' })));
  return app;
}

const app = createTestApp();
const get = (path: string, role?: string) =>
  role ? request(app).get(path).set('x-test-role', role) : request(app).get(path);

describe('US-09 · access by role', () => {
  it('answers 401 with a Vietnamese message when nobody is signed in', async () => {
    for (const path of ['/any', '/staff', '/admin']) {
      const res = await get(path);
      expect(res.status).toBe(401);
      expect(res.body.error).toEqual({
        code: 'UNAUTHENTICATED',
        message: 'Bạn cần đăng nhập để tiếp tục.',
      });
    }
  });

  it('hands the signed-in user to the route', async () => {
    const res = await get('/any', 'nguoi_hoc');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'id-nguoi_hoc' });
  });

  it('answers 403 to a learner who calls a teacher or administrator API', async () => {
    for (const path of ['/staff', '/admin']) {
      const res = await get(path, 'nguoi_hoc');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('lets teachers into teacher APIs but not into administrator APIs', async () => {
    await get('/staff', 'nguoi_day').expect(200);
    await get('/admin', 'nguoi_day').expect(403);
  });

  it('lets administrators into both', async () => {
    await get('/staff', 'quan_tri').expect(200);
    await get('/admin', 'quan_tri').expect(200);
  });
});
