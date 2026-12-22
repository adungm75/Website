import {
  DEFAULT_SESSION_CONFIG,
  sessionSchema,
  type AiSettingsView,
  type AuditPage,
  type ProctoringDefaults,
  type SessionConfig,
} from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, startAttempt, type ExamFixture } from '../../test/exam-fixture';
import { signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';

const ADMIN_EMAIL = 'admin@demo.local';
const ctx = createTestContext({ ADMIN_EMAIL });
const app = createApp(ctx.container);
let fx: ExamFixture;
let admin: Browser;

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
  admin = await signUpVerified(app, ctx, { email: ADMIN_EMAIL, name: 'Quản Trị Viên' });
});
afterAll(() => ctx.close());

const STRICT: ProctoringDefaults = {
  enabled: true,
  camera: 'tat',
  countedTypes: ['04', '05'],
  fullscreen: false,
  thresholds: { noFaceSeconds: 5, turnDegrees: 45 },
};

describe('US-51 criterion 1 · proctoring defaults', () => {
  it('inherits phone detection and honors an explicit opt-out by the teacher', async () => {
    const defaults = {
      ...DEFAULT_SESSION_CONFIG.proctoring,
      countedTypes: ['11'],
    };
    await admin.patch('/api/admin/proctoring-defaults').send(defaults).expect(200);
    const inherited = await openSession(ctx, fx);
    expect(inherited.config.proctoring).toEqual(defaults);
    const prepared = await fx.learner.get(`/api/sessions/${inherited.id}/prepare`).expect(200);
    expect(prepared.body.session.proctoring.phoneDetection).toBe(true);
    const own = await openSession(ctx, fx, {
      config: { proctoring: { countedTypes: ['02'] } },
    });
    const disabled = await fx.learner.get(`/api/sessions/${own.id}/prepare`).expect(200);
    expect(disabled.body.session.proctoring.phoneDetection).toBeFalsy();
    expect(own.config.proctoring.countedTypes).not.toContain('11');
  });

  it('starts from section 8.4 and lets the administrator change it, with an audit entry', async () => {
    expect((await admin.get('/api/admin/proctoring-defaults').expect(200)).body).toEqual(
      DEFAULT_SESSION_CONFIG.proctoring,
    );
    expect(
      (await admin.patch('/api/admin/proctoring-defaults').send(STRICT).expect(200)).body,
    ).toEqual(STRICT);
    expect((await admin.get('/api/admin/proctoring-defaults').expect(200)).body).toEqual(STRICT);

    const entry = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { action: 'settings.proctoring' },
    });
    expect(entry.details).toMatchObject({
      before: DEFAULT_SESSION_CONFIG.proctoring,
      after: STRICT,
    });
  });

  it('applies to the sessions made after, never to those already made', async () => {
    const before = await openSession(ctx, fx, { title: 'Trước' });
    await admin.patch('/api/admin/proctoring-defaults').send(STRICT).expect(200);

    // The scheduling form starts from the new defaults.
    const defaults = (await fx.teacher.get('/api/session-defaults').expect(200))
      .body as SessionConfig;
    expect(defaults.proctoring).toEqual(STRICT);
    expect(defaults.review).toBe(DEFAULT_SESSION_CONFIG.review);

    // A session made without its own proctoring takes them too, and the exam page gets the
    // thresholds.
    const after = await openSession(ctx, fx, { title: 'Sau' });
    expect(after.config.proctoring).toEqual(STRICT);
    const started = await startAttempt(fx, after.id);
    const attempt = (await fx.learner.get(`/api/attempts/${started}`).expect(200)).body as {
      proctoring: { thresholds: unknown };
    };
    expect(attempt.proctoring.thresholds).toEqual(STRICT.thresholds);
    // What the request says wins; the rest still comes from the administrator's defaults.
    const own = await openSession(ctx, fx, {
      title: 'Riêng',
      config: { proctoring: { enabled: false, thresholds: { turnDegrees: 30 } } },
    });
    expect(own.config.proctoring).toEqual({
      ...STRICT,
      enabled: false,
      thresholds: { noFaceSeconds: 5, turnDegrees: 30 },
    });

    const kept = sessionSchema.parse(
      (await fx.teacher.get(`/api/sessions/${before.id}`).expect(200)).body,
    );
    expect(kept.config.proctoring).toEqual(DEFAULT_SESSION_CONFIG.proctoring);
  });

  it('refuses a wrong value and anyone but an administrator', async () => {
    const res = await admin
      .patch('/api/admin/proctoring-defaults')
      .send({ ...STRICT, countedTypes: ['06'] })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    // The whole form is sent: a missing field is an error, never a silent reset.
    await admin.patch('/api/admin/proctoring-defaults').send({ enabled: false }).expect(400);
    await admin
      .patch('/api/admin/proctoring-defaults')
      .send({ ...STRICT, thresholds: { noFaceSeconds: 0, turnDegrees: 35 } })
      .expect(400);
    await fx.teacher.patch('/api/admin/proctoring-defaults').send(STRICT).expect(403);
    await fx.teacher.get('/api/admin/proctoring-defaults').expect(403);
    await fx.learner.get('/api/session-defaults').expect(403);
  });
});

describe('US-51 criterion 1 · AI provider and quota', () => {
  it('changes the daily quota the teachers see, with an audit entry', async () => {
    const start = (await admin.get('/api/admin/ai-settings').expect(200)).body as AiSettingsView;
    expect(start).toEqual({ provider: 'mock', dailyLimit: 50, available: ['mock'] });

    await admin
      .patch('/api/admin/ai-settings')
      .send({ provider: 'mock', dailyLimit: 2 })
      .expect(200);
    const usage = (await fx.teacher.get('/api/ai/usage').expect(200)).body as { limit: number };
    expect(usage.limit).toBe(2);
    const entry = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'settings.ai' } });
    expect(entry.details).toMatchObject({
      before: { provider: 'mock', dailyLimit: 50 },
      after: { provider: 'mock', dailyLimit: 2 },
    });
  });

  it('refuses a provider whose key the server does not have', async () => {
    const res = await admin
      .patch('/api/admin/ai-settings')
      .send({ provider: 'groq', dailyLimit: 50 })
      .expect(400);
    expect(res.body.error.code).toBe('AI_PROVIDER_UNAVAILABLE');
    await fx.teacher.get('/api/admin/ai-settings').expect(403);
  });
});

describe('US-51 criterion 2 · audit log', () => {
  it('filters by person, action and time, newest first', async () => {
    await admin.patch('/api/admin/proctoring-defaults').send(STRICT).expect(200);
    ctx.clock.advance(60 * 60_000);
    const middle = ctx.clock.now().toISOString();
    ctx.clock.advance(60 * 60_000);
    await openSession(ctx, fx, { title: 'Ca có nhật ký' });

    const all = (await admin.get('/api/admin/audit-log').expect(200)).body as AuditPage;
    expect(all.items.map((item) => item.action)).toEqual(['session.create', 'settings.proctoring']);
    expect(all.items[0]?.actor?.name).toBe('Đào Minh Tuấn');

    const byActor = (await admin.get('/api/admin/audit-log?actor=Qu%E1%BA%A3n').expect(200))
      .body as AuditPage;
    expect(byActor.items.map((item) => item.action)).toEqual(['settings.proctoring']);

    const byAction = (await admin.get('/api/admin/audit-log?action=session.create').expect(200))
      .body as AuditPage;
    expect(byAction.total).toBe(1);

    const since = (
      await admin.get(`/api/admin/audit-log?from=${encodeURIComponent(middle)}`).expect(200)
    ).body as AuditPage;
    expect(since.items.map((item) => item.action)).toEqual(['session.create']);
    const until = (
      await admin.get(`/api/admin/audit-log?to=${encodeURIComponent(middle)}`).expect(200)
    ).body as AuditPage;
    expect(until.items.map((item) => item.action)).toEqual(['settings.proctoring']);

    // A wildcard is a plain character.
    const wild = (await admin.get('/api/admin/audit-log?actor=%25').expect(200)).body as AuditPage;
    expect(wild.total).toBe(0);
  });

  it('is for administrators only', async () => {
    await fx.teacher.get('/api/admin/audit-log').expect(403);
    await admin.get('/api/admin/audit-log?from=hôm-qua').expect(400);
  });
});
