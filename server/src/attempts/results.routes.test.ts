import { attemptResultSchema, myResultSchema, type SessionConfigInput } from '@app/shared';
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

/** A session (open now, closing in 10 minutes, 45 minutes long), and one attempt submitted. */
async function submitted(config: SessionConfigInput) {
  const session = await openSession(ctx, fx, {
    closeAt: new Date(ctx.clock.now().getTime() + 10 * 60_000).toISOString(),
    config,
  });
  const attemptId = await startAttempt(fx, session.id);
  await fx.learner
    .post(`/api/attempts/${attemptId}/submit`)
    .send({
      method: 'nguoi_hoc',
      answers: [
        {
          questionId: fx.questionIds[0],
          response: { choice: 'b' },
          savedAt: ctx.clock.now().toISOString(),
        },
      ],
    })
    .expect(200);
  return { session, attemptId };
}

const result = async (attemptId: string, client = fx.learner) =>
  attemptResultSchema.parse(
    (await client.get(`/api/attempts/${attemptId}/result`).expect(200)).body,
  );

/** The session ends at close (10 min) + 45 min. */
const toEnd = () => ctx.clock.advance(56 * 60_000);

describe('US-30 criterion 1 · each review mode shows its own amount', () => {
  it('khong: nothing but that it was submitted', async () => {
    const { attemptId } = await submitted({ review: 'khong', reviewAfter: null });
    expect(await result(attemptId)).toMatchObject({
      level: 'khong',
      score: null,
      maxScore: null,
      scale10: null,
      questions: null,
      moreAt: null,
    });
  });

  it('chi_diem: the score, out of the maximum and on a scale of 10', async () => {
    const { attemptId } = await submitted({ review: 'chi_diem', reviewAfter: null });
    expect(await result(attemptId)).toMatchObject({
      level: 'chi_diem',
      score: 1,
      maxScore: 6.5,
      scale10: 1.54,
      questions: null,
    });
  });

  it('bai_lam: the work, never the right answers; the score of each question once the session ends', async () => {
    const { attemptId } = await submitted({ review: 'bai_lam', reviewAfter: null });
    toEnd();
    const view = await result(attemptId);
    expect(view.level).toBe('bai_lam');
    expect(view.questions).toHaveLength(4);
    const first = view.questions!.find((question) => question.id === fx.questionIds[0])!;
    expect(first).toMatchObject({
      response: { choice: 'b' },
      score: 1,
      points: 1,
      answerKey: null,
    });
    expect(view.questions!.find((question) => question.id === fx.questionIds[1])).toMatchObject({
      response: null,
      score: 0,
    });
    expect(JSON.stringify(view)).not.toMatch(/"correct/);
  });
});

describe('the score of each question waits for the end of the whole session (decision of 29/11/2026)', () => {
  it('shows the total and the work, but no question score, while the session is running', async () => {
    const { attemptId } = await submitted({ review: 'bai_lam', reviewAfter: null });
    const view = await result(attemptId);
    expect(view.score).toBe(1);
    expect(view.questions).toHaveLength(4);
    expect(view.questions!.every((question) => question.score === null)).toBe(true);
    expect(view.questions!.every((question) => question.answerKey === null)).toBe(true);
  });

  it('shows every score at once when the session ends', async () => {
    const { attemptId } = await submitted({ review: 'bai_lam', reviewAfter: null });
    toEnd();
    const view = await result(attemptId);
    expect(view.questions!.map((question) => question.score)).toEqual(
      expect.not.arrayContaining([null]),
    );
  });
});

describe('US-30 criterion 2 · the right answers wait for the end of the session', () => {
  it('shows the work only, then the right answers once the session has ended', async () => {
    const { attemptId } = await submitted({ review: 'bai_lam_va_dap_an', reviewAfter: null });
    const before = await result(attemptId);
    expect(before.level).toBe('bai_lam');
    expect(before.questions!.every((question) => question.answerKey === null)).toBe(true);
    expect(before.questions!.every((question) => question.score === null)).toBe(true);
    expect(before.moreAt).not.toBeNull();

    toEnd();
    const after = await result(attemptId);
    expect(after.level).toBe('bai_lam_va_dap_an');
    const first = after.questions!.find((question) => question.id === fx.questionIds[0])!;
    expect(first.answerKey).toEqual({ correct: 'b' });
    expect(after.moreAt).toBeNull();
  });
});

describe('US-30 criterion 3 · "open the work and answers K after the end"', () => {
  it('shows only the score until the end + K, then the work and the right answers', async () => {
    const { session, attemptId } = await submitted({
      review: 'chi_diem',
      reviewAfter: { amount: 2, unit: 'gio' },
    });
    const before = await result(attemptId);
    expect(before).toMatchObject({ level: 'chi_diem', score: 1, questions: null });
    // close + 45 minutes + 2 hours, by the server's clock.
    const end = new Date(session.closeAt).getTime() + 45 * 60_000;
    expect(before.moreAt).toBe(new Date(end + 2 * 3_600_000).toISOString());

    toEnd();
    expect((await result(attemptId)).level).toBe('chi_diem');
    ctx.clock.set(new Date(end + 2 * 3_600_000));
    const after = await result(attemptId);
    expect(after.level).toBe('bai_lam_va_dap_an');
    expect(
      after.questions!.find((question) => question.id === fx.questionIds[0])!.answerKey,
    ).toEqual({
      correct: 'b',
    });
  });

  it('counts K in days too, and keeps the session’s own mode without K', async () => {
    const { session, attemptId } = await submitted({
      review: 'chi_diem',
      reviewAfter: { amount: 1, unit: 'ngay' },
    });
    const end = new Date(session.closeAt).getTime() + 45 * 60_000;
    expect((await result(attemptId)).moreAt).toBe(new Date(end + 86_400_000).toISOString());
  });
});

describe('US-30 · the edges of the rules', () => {
  it('counts K from an end that keeps the extra minutes of an attempt already submitted', async () => {
    const { session, attemptId } = await submitted({
      review: 'chi_diem',
      reviewAfter: { amount: 1, unit: 'gio' },
    });
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { extraMinutes: 15 } });
    const end = new Date(session.closeAt).getTime() + (45 + 15) * 60_000;
    expect((await result(attemptId)).moreAt).toBe(new Date(end + 3_600_000).toISOString());
  });

  it('shows the right answers of a cancelled session', async () => {
    const { session, attemptId } = await submitted({
      review: 'bai_lam_va_dap_an',
      reviewAfter: null,
    });
    await fx.teacher.post(`/api/sessions/${session.id}/cancel`).expect(200);
    expect((await result(attemptId)).level).toBe('bai_lam_va_dap_an');
  });

  it('keeps an attempt visible to a learner who has left the class, and a stopped one too', async () => {
    const { attemptId } = await submitted({ review: 'chi_diem', reviewAfter: null });
    await fx.teacher.delete(`/api/classes/${fx.classId}/members/${fx.learnerId}`).expect(204);
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { status: 'bi_dung' } });
    expect(await result(attemptId)).toMatchObject({ status: 'bi_dung', score: 1 });
  });
});

describe('US-30 criterion 4 · each learner sees only their own', () => {
  it('refuses another learner and the teacher, and an attempt still in progress', async () => {
    const { attemptId } = await submitted({ review: 'bai_lam', reviewAfter: null });
    await fx.other.get(`/api/attempts/${attemptId}/result`).expect(403);
    await fx.teacher.get(`/api/attempts/${attemptId}/result`).expect(403);

    const second = await openSession(ctx, fx, { title: 'Ca hai' });
    const running = await startAttempt(fx, second.id);
    const res = await fx.learner.get(`/api/attempts/${running}/result`).expect(409);
    expect(res.body.error.code).toBe('ATTEMPT_IN_PROGRESS');
  });
});

describe('US-30 · the list of results', () => {
  it('lists the learner’s submitted attempts with the score only where it may be seen', async () => {
    await submitted({ review: 'chi_diem', reviewAfter: null });
    await submitted({ review: 'khong', reviewAfter: null });
    const list = ((await fx.learner.get('/api/me/results').expect(200)).body as unknown[]).map(
      (item) => myResultSchema.parse(item),
    );
    expect(list.map((item) => item.score).sort()).toEqual([1, null].sort());
    await fx.teacher.get('/api/me/results').expect(403);
  });
});
