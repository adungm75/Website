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
const attempt = () => ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
const violations = () =>
  ctx.prisma.violation.findMany({ where: { attemptId }, orderBy: { occurredAt: 'asc' } });
const audit = (action: string) => ctx.prisma.auditLog.findMany({ where: { action } });

/** Four counted violations, 4 seconds apart: the attempt is stopped. */
async function stop() {
  for (const type of ['04', '05', '07', '10']) {
    await send(type);
    ctx.clock.advance(4_000);
  }
}

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
  sessionId = (await openSession(ctx, fx)).id;
  attemptId = await startAttempt(fx, sessionId);
});
afterAll(() => ctx.close());

describe('US-36 criterion 1 · dismissing a violation', () => {
  it('takes one off the count, marks it dismissed, tells the learner and logs it', async () => {
    const toUser = vi.spyOn(ctx.container.realtime, 'toUser');
    await send('04');
    ctx.clock.advance(4_000);
    await send('05');
    const [first] = await violations();
    await fx.teacher
      .post(`/api/violations/${first!.id}/dismiss`)
      .send({ reason: 'Máy tự mở thông báo' })
      .expect(200);
    expect((await attempt()).violationCount).toBe(1);
    expect((await violations())[0]).toMatchObject({
      handling: 'da_go',
      dismissReason: 'Máy tự mở thông báo',
      dismissedAt: ctx.clock.now(),
    });
    expect(toUser).toHaveBeenCalledWith(fx.learnerId, 'attempt:updated', {
      attemptId,
      status: 'dang_lam',
      count: 1,
    });
    expect(await audit('violation.dismiss')).toHaveLength(1);
    toUser.mockRestore();
  });

  it('takes one off a stopped attempt too, as the criterion says (3 → 2)', async () => {
    await stop();
    const [, , , last] = await violations();
    await fx.teacher.post(`/api/violations/${last!.id}/dismiss`).send({}).expect(200);
    expect(await attempt()).toMatchObject({ violationCount: 2, status: 'bi_dung' });
  });

  it('needs no reason, and refuses one already dismissed or not counted', async () => {
    await ctx.container.proctoring.receive(learner(), {
      attemptId,
      type: '04',
      at: ctx.clock.now().toISOString(),
    });
    const [row] = await violations();
    await fx.teacher.post(`/api/violations/${row!.id}/dismiss`).send({}).expect(200);
    await fx.teacher.post(`/api/violations/${row!.id}/dismiss`).send({}).expect(409);
    await ctx.prisma.violation.create({
      data: { attemptId, type: '08', counted: false, occurredAt: ctx.clock.now() },
    });
    const uncounted = (await violations()).find((item) => !item.counted)!;
    await fx.teacher.post(`/api/violations/${uncounted.id}/dismiss`).send({}).expect(409);
    expect((await attempt()).violationCount).toBe(0);
  });
});

describe('US-36 criterion 2 · reopening a stopped attempt', () => {
  it('puts it back in progress with extra minutes, keeps the count at 3, and the next one stops it again', async () => {
    await stop();
    expect((await attempt()).status).toBe('bi_dung');
    const res = await fx.teacher
      .post(`/api/attempts/${attemptId}/reopen`)
      .send({ extraMinutes: 10 })
      .expect(200);
    const reopened = await attempt();
    expect(reopened).toMatchObject({
      status: 'dang_lam',
      violationCount: 3,
      submittedAt: null,
      submitMethod: null,
      score: null,
    });
    expect(res.body).toMatchObject({
      status: 'dang_lam',
      deadlineAt: reopened.deadlineAt.toISOString(),
    });
    expect(await audit('attempt.reopen')).toHaveLength(1);

    // The learner works on, and the next counted violation stops it again.
    await fx.learner
      .put(`/api/attempts/${attemptId}/answers`)
      .send({
        answers: [
          {
            questionId: fx.questionIds[0],
            response: { choice: 'b' },
            savedAt: ctx.clock.now().toISOString(),
          },
        ],
      })
      .expect(200);
    ctx.clock.advance(4_000);
    await send('04');
    expect(await attempt()).toMatchObject({
      status: 'bi_dung',
      submitMethod: 'dung_bai',
      score: 1,
    });
  });

  it('gives a deadline already past at least the extra minutes from now', async () => {
    await stop();
    const stopped = await attempt();
    ctx.clock.set(new Date(stopped.deadlineAt.getTime() + 60_000));
    await fx.teacher
      .post(`/api/attempts/${attemptId}/reopen`)
      .send({ extraMinutes: 5 })
      .expect(200);
    expect((await attempt()).deadlineAt).toEqual(new Date(ctx.clock.now().getTime() + 5 * 60_000));
  });

  it('keeps the answers, clears the grading, and moves the end of the session by the real shift', async () => {
    await fx.learner
      .put(`/api/attempts/${attemptId}/answers`)
      .send({
        answers: [
          {
            questionId: fx.questionIds[0],
            response: { choice: 'b' },
            savedAt: ctx.clock.now().toISOString(),
          },
        ],
      })
      .expect(200);
    await stop();
    const stopped = await attempt();
    // Past the deadline by 3 minutes: 5 more minutes from now is 8 past the old deadline.
    ctx.clock.set(new Date(stopped.deadlineAt.getTime() + 3 * 60_000));
    await fx.teacher
      .post(`/api/attempts/${attemptId}/reopen`)
      .send({ extraMinutes: 5 })
      .expect(200);
    const reopened = await attempt();
    expect(reopened.extraMinutes).toBe(8);
    expect(reopened.lastHeartbeatAt).toEqual(ctx.clock.now());
    const answers = await ctx.prisma.answer.findMany({ where: { attemptId } });
    expect(answers).toHaveLength(1);
    expect(answers[0]).toMatchObject({ response: { choice: 'b' }, score: null });
  });

  it('refuses to reopen with no extra minutes once the deadline has passed', async () => {
    await stop();
    const stopped = await attempt();
    ctx.clock.set(new Date(stopped.deadlineAt.getTime() + 60_000));
    await fx.teacher
      .post(`/api/attempts/${attemptId}/reopen`)
      .send({ extraMinutes: 0 })
      .expect(409);
  });

  it('refuses to reopen in a cancelled session, or when a later attempt exists', async () => {
    await stop();
    const second = await openSession(ctx, fx, { title: 'Hai lượt', maxAttempts: 2 });
    const first = await startAttempt(fx, second.id);
    attemptId = first;
    await stop();
    await startAttempt(fx, second.id);
    await fx.teacher.post(`/api/attempts/${first}/reopen`).send({ extraMinutes: 5 }).expect(409);

    const third = await openSession(ctx, fx, { title: 'Sẽ hủy' });
    attemptId = await startAttempt(fx, third.id);
    await stop();
    await fx.teacher.post(`/api/sessions/${third.id}/cancel`).expect(200);
    await fx.teacher
      .post(`/api/attempts/${attemptId}/reopen`)
      .send({ extraMinutes: 5 })
      .expect(409);
  });

  it('refuses another teacher', async () => {
    await stop();
    const other = await signUpVerified(app, ctx, {
      email: 'khac2@example.com',
      name: 'Người dạy khác',
    });
    await ctx.prisma.user.update({
      where: { email: 'khac2@example.com' },
      data: { role: 'nguoi_day' },
    });
    await other.post(`/api/attempts/${attemptId}/reopen`).send({ extraMinutes: 5 }).expect(403);
  });

  it('refuses to reopen an attempt that was not stopped (criterion 4)', async () => {
    await fx.teacher.post(`/api/attempts/${attemptId}/reopen`).send({}).expect(409);
  });
});

describe('US-36 criterion 3 · extra minutes', () => {
  it('moves the deadline, tells the learner and logs it', async () => {
    const toUser = vi.spyOn(ctx.container.realtime, 'toUser');
    const before = await attempt();
    await fx.teacher.post(`/api/attempts/${attemptId}/extra-time`).send({ minutes: 5 }).expect(200);
    const after = await attempt();
    expect(after.deadlineAt).toEqual(new Date(before.deadlineAt.getTime() + 5 * 60_000));
    expect(after.extraMinutes).toBe(5);
    expect(toUser).toHaveBeenCalledWith(fx.learnerId, 'attempt:updated', {
      attemptId,
      status: 'dang_lam',
      count: 0,
      deadlineAt: after.deadlineAt.toISOString(),
    });
    expect(await audit('attempt.extra_time')).toHaveLength(1);
    toUser.mockRestore();
  });

  it('checks the minutes, and refuses an attempt that is over', async () => {
    await fx.teacher.post(`/api/attempts/${attemptId}/extra-time`).send({ minutes: 0 }).expect(400);
    await fx.teacher
      .post(`/api/attempts/${attemptId}/extra-time`)
      .send({ minutes: 500 })
      .expect(400);
    await fx.learner
      .post(`/api/attempts/${attemptId}/submit`)
      .send({ method: 'nguoi_hoc' })
      .expect(200);
    await fx.teacher.post(`/api/attempts/${attemptId}/extra-time`).send({ minutes: 5 }).expect(409);
  });
});

describe('US-36 · only the teacher of the class', () => {
  it('refuses another teacher and the learner', async () => {
    await send('04');
    const [row] = await violations();
    const other = await signUpVerified(app, ctx, {
      email: 'khac@example.com',
      name: 'Người dạy khác',
    });
    await ctx.prisma.user.update({
      where: { email: 'khac@example.com' },
      data: { role: 'nguoi_day' },
    });
    await other.post(`/api/violations/${row!.id}/dismiss`).send({}).expect(403);
    await other.post(`/api/attempts/${attemptId}/extra-time`).send({ minutes: 5 }).expect(403);
    await fx.learner.post(`/api/violations/${row!.id}/dismiss`).send({}).expect(403);
    await fx.teacher.post('/api/violations/nope/dismiss').send({}).expect(404);
  });
});
