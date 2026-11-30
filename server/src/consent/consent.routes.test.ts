import {
  attemptViewSchema,
  CONSENT_VERSION,
  consentStatusSchema,
  prepareSchema,
} from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, type ExamFixture } from '../../test/exam-fixture';
import { tinyJpeg } from '../../test/jpeg-fixture';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);
let fx: ExamFixture;
let sessionId: string;

const status = async () =>
  consentStatusSchema.parse((await fx.learner.get('/api/me/consent').expect(200)).body);
const prepare = async () =>
  prepareSchema.parse(
    (await fx.learner.get(`/api/sessions/${sessionId}/prepare`).expect(200)).body,
  );
const start = () => fx.learner.post(`/api/sessions/${sessionId}/start`).send({});
const viewOf = async (attemptId: string) =>
  attemptViewSchema.parse((await fx.learner.get(`/api/attempts/${attemptId}`).expect(200)).body);

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
  // The fixture's learners agreed already; these tests start from nothing.
  await ctx.prisma.consent.deleteMany();
  sessionId = (await openSession(ctx, fx)).id;
});
afterAll(() => ctx.close());

describe('the learner’s consent (US-40, C2)', () => {
  it('starts with no consent, records an agreement to the current version, and a withdrawal', async () => {
    expect(await status()).toMatchObject({
      version: CONSENT_VERSION,
      state: 'chua',
      grantedAt: null,
      withdrawnAt: null,
    });
    await fx.learner.post('/api/me/consent').send({ version: CONSENT_VERSION }).expect(200);
    expect(await status()).toMatchObject({
      state: 'dong_y',
      grantedAt: ctx.clock.now().toISOString(),
    });
    ctx.clock.advance(60_000);
    await fx.learner.post('/api/me/consent/withdraw').expect(200);
    expect(await status()).toMatchObject({
      state: 'da_rut',
      withdrawnAt: ctx.clock.now().toISOString(),
    });
    // Agreeing again is a new consent.
    await fx.learner.post('/api/me/consent').send({ version: CONSENT_VERSION }).expect(200);
    expect(await status()).toMatchObject({ state: 'dong_y', withdrawnAt: null });
    expect(await ctx.prisma.consent.count({ where: { learnerId: fx.learnerId } })).toBe(2);
  });

  it('refuses an agreement to a text that is no longer current', async () => {
    const res = await fx.learner
      .post('/api/me/consent')
      .send({ version: '2020-01-01' })
      .expect(409);
    expect(res.body.error.code).toBe('CONSENT_OUTDATED');
  });

  it('asks again when the text changed since the learner agreed (criterion 1)', async () => {
    await ctx.prisma.consent.create({
      data: {
        learnerId: fx.learnerId,
        grantedBy: 'ban_than',
        method: 'man_hinh',
        grantedAt: ctx.clock.now(),
        contentVersion: '2020-01-01',
      },
    });
    expect((await status()).state).toBe('chua');
    expect((await prepare()).consent).toMatchObject({
      needed: true,
      cameraAllowed: false,
      withdrawn: false,
    });
  });

  it('is the learner’s own: a teacher has none to give', async () => {
    await fx.teacher.get('/api/me/consent').expect(403);
    await fx.teacher.post('/api/me/consent').send({ version: CONSENT_VERSION }).expect(403);
  });
});

describe('consent before an exam (US-40 criteria 1 to 3)', () => {
  it('H3 asks for consent and the server refuses to start without it (criteria 1, 2)', async () => {
    expect((await prepare()).consent).toMatchObject({
      needed: true,
      cameraAllowed: false,
      withdrawn: false,
    });
    const res = await start().expect(409);
    expect(res.body.error).toMatchObject({
      code: 'CONSENT_REQUIRED',
      message: 'Bạn cần đồng ý với việc giám sát trước khi vào thi.',
    });
    expect(await ctx.prisma.attempt.count()).toBe(0);
  });

  it('starts with the camera once the learner agreed, and records when', async () => {
    await fx.learner.post('/api/me/consent').send({ version: CONSENT_VERSION }).expect(200);
    const agreedAt = ctx.clock.now();
    ctx.clock.advance(1_000);
    expect((await prepare()).consent).toMatchObject({
      needed: false,
      cameraAllowed: true,
      withdrawn: false,
    });
    const { attemptId } = (await start().expect(201)).body as { attemptId: string };
    const row = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(row.consentAt).toEqual(agreedAt);
    expect((await viewOf(attemptId)).proctoring.camera).toBe('bat_buoc_may_tinh');
  });

  it('after a withdrawal, the next exam runs without the camera (criterion 3)', async () => {
    await fx.learner.post('/api/me/consent').send({ version: CONSENT_VERSION }).expect(200);
    await fx.learner.post('/api/me/consent/withdraw').expect(200);
    expect((await prepare()).consent).toMatchObject({
      needed: false,
      cameraAllowed: false,
      withdrawn: true,
    });
    const { attemptId } = (await start().expect(201)).body as { attemptId: string };
    const row = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(row.consentAt).toBeNull();
    expect((await viewOf(attemptId)).proctoring.camera).toBe('tat');

    // The server takes no camera event and no photo from it.
    const learner = { id: fx.learnerId, role: 'nguoi_hoc' as const };
    const event = (type: string) => ({ attemptId, type, at: ctx.clock.now().toISOString() });
    expect(await ctx.container.proctoring.accept(learner, event('01'))).toBeNull();
    const violationId = (await ctx.container.proctoring.accept(learner, event('04')))!;
    await fx.learner
      .post(`/api/attempts/${attemptId}/violations/${violationId}/evidence`)
      .set('Content-Type', 'image/jpeg')
      .send(tinyJpeg(320, 240))
      .expect(403)
      .expect((res) => expect(res.body.error.code).toBe('NO_CAMERA_CONSENT'));
  });

  it('withdrawing during an exam leaves that exam as it started', async () => {
    await fx.learner.post('/api/me/consent').send({ version: CONSENT_VERSION }).expect(200);
    const { attemptId } = (await start().expect(201)).body as { attemptId: string };
    await fx.learner.post('/api/me/consent/withdraw').expect(200);
    expect((await viewOf(attemptId)).proctoring.camera).toBe('bat_buoc_may_tinh');
  });

  it('needs no consent for a session that does not proctor', async () => {
    sessionId = (
      await openSession(ctx, fx, {
        title: 'Không giám sát',
        config: { proctoring: { enabled: false } },
      })
    ).id;
    expect((await prepare()).consent).toMatchObject({
      needed: false,
      cameraAllowed: false,
      withdrawn: false,
    });
    await start().expect(201);
  });
});
