import { monitorSnapshotSchema, monitorViolationsSchema } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, startAttempt, type ExamFixture } from '../../test/exam-fixture';
import { signUpVerified } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);
let fx: ExamFixture;
let sessionId: string;
let attemptId: string;

const learner = () => ({ id: fx.learnerId, role: 'nguoi_hoc' as const });
const send = (type: string) =>
  ctx.container.proctoring.receive(learner(), {
    attemptId,
    type,
    at: ctx.clock.now().toISOString(),
  });
const snapshot = async () =>
  monitorSnapshotSchema.parse(
    (await fx.teacher.get(`/api/sessions/${sessionId}/monitor`).expect(200)).body,
  );

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
  // A second learner of the class, who has not started.
  const classroom = await ctx.prisma.classroom.findUniqueOrThrow({ where: { id: fx.classId } });
  await fx.other.post('/api/classes/join').send({ code: classroom.joinCode }).expect(200);
  sessionId = (await openSession(ctx, fx, { title: 'Giữa kì' })).id;
  attemptId = await startAttempt(fx, sessionId);
});
afterAll(() => ctx.close());

describe('GET /api/sessions/:id/monitor (US-34 criterion 1)', () => {
  it('lists every learner of the class with the state of their attempt', async () => {
    await fx.learner
      .put(`/api/attempts/${attemptId}/answers`)
      .send({
        answers: [
          {
            questionId: fx.questionIds[0],
            response: { choice: 'a' },
            savedAt: ctx.clock.now().toISOString(),
          },
        ],
      })
      .expect(200);
    await send('04');
    const body = await snapshot();
    expect(body.session).toMatchObject({
      id: sessionId,
      title: 'Giữa kì',
      classroomName: 'Nhóm 01',
    });
    expect(body.questionCount).toBe(4);
    const an = body.learners.find((row) => row.name === 'Nguyễn Văn An')!;
    expect(an).toMatchObject({
      attemptId,
      status: 'dang_lam',
      device: 'may_tinh',
      answered: 1,
      violationCount: 1,
      signalLost: false,
    });
    expect(body.learners.find((row) => row.name === 'Trần Thị Bình')).toMatchObject({
      attemptId: null,
      status: 'chua_vao',
      answered: 0,
    });
    expect(body.events[0]).toMatchObject({
      kind: 'violation',
      attemptId,
      learnerId: fx.learnerId,
      level: 1,
      reason: 'Chuyển sang tab khác',
    });
  });

  it('shows a lost signal at once, from the last heartbeat', async () => {
    ctx.clock.advance(31_000);
    const an = (await snapshot()).learners.find((row) => row.attemptId === attemptId)!;
    expect(an.signalLost).toBe(true);
  });
});

describe('GET /api/monitor/attempts/:id/violations (US-34 criterion 4)', () => {
  it('gives the full log newest first, counted or not, and dismissed ones too', async () => {
    await send('04');
    ctx.clock.advance(1_000);
    await send('07');
    ctx.clock.advance(5_000);
    await send('05');
    const res = await fx.teacher.get(`/api/monitor/attempts/${attemptId}/violations`).expect(200);
    const { violations } = monitorViolationsSchema.parse(res.body);
    expect(violations.map((row) => [row.type, row.level, row.eventCount])).toEqual([
      ['05', 2, 1],
      ['04', 1, 2],
    ]);
    expect(violations[0]).toMatchObject({
      counted: true,
      handling: 'chua',
      reason: 'Rời trang thi hoặc ẩn trang',
    });
  });
});

describe('US-34 criterion 5 · only the teacher of the class', () => {
  it('refuses another teacher, and learners', async () => {
    const otherTeacher = await signUpVerified(app, ctx, {
      email: 'khac@example.com',
      name: 'Người dạy khác',
    });
    await ctx.prisma.user.update({
      where: { email: 'khac@example.com' },
      data: { role: 'nguoi_day' },
    });
    await otherTeacher.get(`/api/sessions/${sessionId}/monitor`).expect(403);
    await otherTeacher.get(`/api/monitor/attempts/${attemptId}/violations`).expect(403);
    await fx.learner.get(`/api/sessions/${sessionId}/monitor`).expect(403);
    await fx.teacher.get('/api/sessions/nope/monitor').expect(404);
  });
});

describe('US-34 criterion 2 · events go to the monitor room at once', () => {
  it('sends a violation, a start and a submit to the session’s room', async () => {
    const toSession = vi.spyOn(ctx.container.realtime, 'toSession');
    await send('04');
    await fx.learner
      .post(`/api/attempts/${attemptId}/submit`)
      .send({ method: 'nguoi_hoc' })
      .expect(200);
    const kinds = toSession.mock.calls.map(([id, name, payload]) => [
      id,
      name,
      (payload as { kind: string }).kind,
    ]);
    expect(kinds).toEqual([
      [sessionId, 'monitor:event', 'violation'],
      [sessionId, 'monitor:event', 'submitted'],
    ]);
    toSession.mockRestore();
  });

  it('sends the start of an attempt and a lost signal', async () => {
    const toSession = vi.spyOn(ctx.container.realtime, 'toSession');
    const classroom = await ctx.prisma.classroom.findUniqueOrThrow({ where: { id: fx.classId } });
    expect(classroom).toBeTruthy();
    await startAttempt(fx, sessionId, fx.other);
    ctx.clock.advance(31_000);
    await ctx.container.proctoring.detectLostSignals();
    const kinds = toSession.mock.calls.map(([, , payload]) => (payload as { kind: string }).kind);
    expect(kinds).toContain('started');
    expect(kinds).toContain('signal_lost');
    toSession.mockRestore();
  });

  it('lets only the teacher of the class join the room', async () => {
    expect(
      await ctx.container.monitor.canWatch({ id: fx.learnerId, role: 'nguoi_hoc' }, sessionId),
    ).toBe(false);
    const teacher = await ctx.prisma.user.findUniqueOrThrow({
      where: { email: 'tuan@example.com' },
    });
    expect(
      await ctx.container.monitor.canWatch({ id: teacher.id, role: 'nguoi_day' }, sessionId),
    ).toBe(true);
    expect(
      await ctx.container.monitor.canWatch({ id: teacher.id, role: 'nguoi_day' }, 'nope'),
    ).toBe(false);
  });
});
