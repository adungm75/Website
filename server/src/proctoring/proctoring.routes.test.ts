import { attemptViolationsSchema } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, startAttempt, type ExamFixture } from '../../test/exam-fixture';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);
let fx: ExamFixture;
let attemptId: string;

const learner = () => ({ id: fx.learnerId, role: 'nguoi_hoc' as const });
const send = (type: string) =>
  ctx.container.proctoring.receive(learner(), {
    attemptId,
    type,
    at: ctx.clock.now().toISOString(),
  });

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
  const session = await openSession(ctx, fx, {
    config: { proctoring: { countedTypes: ['04', '05', '07'] } },
  });
  attemptId = await startAttempt(fx, session.id);
});
afterAll(() => ctx.close());

describe('GET /api/attempts/:id/violations (US-33 criterion 4)', () => {
  it('lists the learner’s counted violations, oldest first, with level and reason', async () => {
    await send('04');
    ctx.clock.advance(4_000);
    await send('08'); // recorded, not counted: not shown
    ctx.clock.advance(4_000);
    await send('05');
    const res = await fx.learner.get(`/api/attempts/${attemptId}/violations`).expect(200);
    const body = attemptViolationsSchema.parse(res.body);
    expect(body.violations.map((row) => [row.type, row.level, row.reason])).toEqual([
      ['04', 1, 'Chuyển sang tab khác'],
      ['05', 2, 'Rời trang thi hoặc ẩn trang'],
    ]);
  });

  it('leaves out a dismissed violation', async () => {
    await send('04');
    await ctx.prisma.violation.updateMany({ where: { attemptId }, data: { handling: 'da_go' } });
    const res = await fx.learner.get(`/api/attempts/${attemptId}/violations`).expect(200);
    expect(res.body).toEqual({ violations: [] });
  });

  it('refuses another learner and the teacher', async () => {
    await fx.other.get(`/api/attempts/${attemptId}/violations`).expect(403);
    await fx.teacher.get(`/api/attempts/${attemptId}/violations`).expect(403);
    await fx.learner.get('/api/attempts/nope/violations').expect(404);
  });
});
