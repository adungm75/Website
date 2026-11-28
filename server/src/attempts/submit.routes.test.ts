import { submitResultSchema } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, startAttempt, type ExamFixture } from '../../test/exam-fixture';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);
let fx: ExamFixture;

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
});
afterAll(() => ctx.close());

const now = () => ctx.clock.now().toISOString();
const key = (index: number) =>
  fx.stored.get(fx.questionIds[index]!)!.answerKey as Record<string, unknown>;

/** Right on 1, half of 2 (one of two right choices), right on 3, half of 4. */
function answers() {
  const order = key(2).correctOrder as string[];
  const pairs = key(3).correct as Record<string, string>;
  const [firstLeft] = Object.keys(pairs);
  return [
    { questionId: fx.questionIds[0], response: { choice: 'b' }, savedAt: now() },
    { questionId: fx.questionIds[1], response: { choices: ['a'] }, savedAt: now() },
    { questionId: fx.questionIds[2], response: { order }, savedAt: now() },
    {
      questionId: fx.questionIds[3],
      response: { pairs: { [firstLeft!]: pairs[firstLeft!] } },
      savedAt: now(),
    },
  ];
}

const submit = (attemptId: string, body: object, client = fx.learner) =>
  client.post(`/api/attempts/${attemptId}/submit`).send(body);

describe('US-29 · submitting and grading', () => {
  it('saves the last answers, grades at once and closes the attempt (criterion 1)', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
    const res = await submit(attemptId, { method: 'nguoi_hoc', answers: answers() }).expect(200);
    expect(submitResultSchema.parse(res.body)).toEqual({ status: 'da_nop', submittedAt: now() });

    const row = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(row).toMatchObject({
      status: 'da_nop',
      submitMethod: 'nguoi_hoc',
      submittedAt: ctx.clock.now(),
      // 1 + 2 × 1/2 + 2 + 1.5 × 1/2
      score: 4.75,
      maxScore: 6.5,
    });
    const scores = await ctx.prisma.answer.findMany({ where: { attemptId } });
    expect(Object.fromEntries(scores.map((answer) => [answer.questionId, answer.score]))).toEqual({
      [fx.questionIds[0]!]: 1,
      [fx.questionIds[1]!]: 1,
      [fx.questionIds[2]!]: 2,
      [fx.questionIds[3]!]: 0.75,
    });
  });

  it('grades the saved answers when nothing more comes with the submit', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
    await fx.learner
      .put(`/api/attempts/${attemptId}/answers`)
      .send({ answers: answers().slice(0, 1) })
      .expect(200);
    await submit(attemptId, { method: 'nguoi_hoc' }).expect(200);
    const row = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(row).toMatchObject({ score: 1, maxScore: 6.5 });
    // Questions not answered get no row; they simply score nothing.
    expect(await ctx.prisma.answer.count({ where: { attemptId } })).toBe(1);
  });

  it('takes the browser’s submit when time is up, within the grace minute (criterion 3)', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
    // Given before time ran out, sent as the page submits a little after (network delay).
    const given = answers();
    ctx.clock.advance(45 * 60_000 + 30_000);
    await submit(attemptId, { method: 'het_gio', answers: given }).expect(200);
    expect(await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).toMatchObject({
      status: 'da_nop',
      submitMethod: 'het_gio',
      score: 4.75,
    });
  });

  it('after the grace minute keeps only what was saved in time', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
    ctx.clock.advance(47 * 60_000);
    await submit(attemptId, { method: 'het_gio', answers: answers() }).expect(200);
    expect(await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).toMatchObject({
      status: 'da_nop',
      score: 0,
    });
  });

  it('refuses to submit again or to add answers afterwards (criterion 4)', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
    await submit(attemptId, { method: 'nguoi_hoc' }).expect(200);
    const again = await submit(attemptId, { method: 'nguoi_hoc', answers: answers() }).expect(409);
    expect(again.body.error.code).toBe('ATTEMPT_CLOSED');
    await fx.learner
      .put(`/api/attempts/${attemptId}/answers`)
      .send({ answers: answers() })
      .expect(409);
  });

  it('submits once when the button is pressed twice at once', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
    const [a, b] = await Promise.all([
      submit(attemptId, { method: 'nguoi_hoc' }),
      submit(attemptId, { method: 'nguoi_hoc' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
  });

  it('refuses answers of the wrong shape with the submit, and keeps the attempt open', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
    await submit(attemptId, {
      method: 'nguoi_hoc',
      answers: [{ questionId: fx.questionIds[2], response: { choice: 'a' }, savedAt: now() }],
    }).expect(400);
    await submit(attemptId, {
      method: 'nguoi_hoc',
      answers: [{ questionId: 'khong-co', response: { choice: 'a' }, savedAt: now() }],
    }).expect(400);
    expect((await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).status).toBe(
      'dang_lam',
    );
  });

  it('says a second submit finds the attempt already submitted', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
    await submit(attemptId, { method: 'nguoi_hoc' }).expect(200);
    const res = await submit(attemptId, { method: 'nguoi_hoc' }).expect(409);
    expect(res.body.error.message).toBe('Bài làm này đã được nộp.');
  });

  it('is the learner’s own act', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
    await submit(attemptId, { method: 'nguoi_hoc' }, fx.other).expect(403);
    await submit(attemptId, { method: 'nguoi_hoc' }, fx.teacher).expect(403);
    await submit(attemptId, { method: 'may_chu' }).expect(400);
  });
});

describe('cancelling a session with attempts in progress (decision of 29/11/2026)', () => {
  const save = (attemptId: string) =>
    fx.learner
      .put(`/api/attempts/${attemptId}/answers`)
      .send({
        answers: [{ questionId: fx.questionIds[0], response: { choice: 'b' }, savedAt: now() }],
      })
      .expect(200);

  it('submits what was saved, by the server, and grades it', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
    await save(attemptId);

    await fx.teacher.post(`/api/sessions/${session.id}/cancel`).expect(200);

    const row = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(row).toMatchObject({
      status: 'da_nop',
      submitMethod: 'may_chu',
      submittedAt: ctx.clock.now(),
      score: 1,
      maxScore: 6.5,
    });
    // The learner no longer has an attempt to continue, and sees the result by the review mode.
    await fx.learner.get(`/api/attempts/${attemptId}/result`).expect(200);
  });

  it('keeps attempts already submitted as they are, and works with none in progress', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
    await submit(attemptId, { method: 'nguoi_hoc', answers: answers() }).expect(200);
    const before = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });

    ctx.clock.advance(60_000);
    await fx.teacher.post(`/api/sessions/${session.id}/cancel`).expect(200);

    const after = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(after).toMatchObject({ submitMethod: 'nguoi_hoc', score: before.score });
    expect(after.submittedAt).toEqual(before.submittedAt);
  });

  it('does not touch the attempts of another session', async () => {
    const cancelled = await openSession(ctx, fx);
    const other = await openSession(ctx, fx, { title: 'Ca khác' });
    const attemptId = await startAttempt(fx, other.id);
    await fx.teacher.post(`/api/sessions/${cancelled.id}/cancel`).expect(200);
    expect((await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).status).toBe(
      'dang_lam',
    );
  });
});
