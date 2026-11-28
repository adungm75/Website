import pino from 'pino';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, startAttempt, type ExamFixture } from '../../test/exam-fixture';
import { createApp } from '../app';
import { Scheduler } from './scheduler';

const ctx = createTestContext();
const app = createApp(ctx.container);
let fx: ExamFixture;

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
  ctx.mail.length = 0;
});
afterAll(() => ctx.close());

const minutes = (n: number) => new Date(ctx.clock.now().getTime() + n * 60_000).toISOString();
const tick = () => ctx.container.scheduler.tick();
const noticesOf = (type: string) =>
  ctx.prisma.notification.findMany({ where: { recipientId: fx.learnerId, type } });

/** Ticks every 30 seconds over `totalMinutes`, as the real loop does. */
async function runFor(totalMinutes: number) {
  for (let elapsed = 0; elapsed < totalMinutes * 60_000; elapsed += 30_000) {
    ctx.clock.advance(30_000);
    await tick();
  }
}

describe('US-23 · the background loop', () => {
  it('tells the class once when a session is assigned, in the web and by e-mail (criterion 1)', async () => {
    await openSession(ctx, fx, {
      title: 'Ca sáng',
      assignAt: minutes(2),
      openAt: minutes(60),
      closeAt: minutes(120),
    });
    await tick();
    expect(await noticesOf('session.assigned')).toEqual([]);

    await runFor(3);
    await tick();
    await tick();
    const notices = await noticesOf('session.assigned');
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      title: 'Có ca thi mới: Ca sáng',
      link: expect.stringMatching(/^\/ca-thi\/.+\/chuan-bi$/),
    });
    expect(notices[0]!.body).toContain('Lớp Nhóm 01');
    expect(ctx.mail.filter((mail) => mail.to === 'an@example.com')).toHaveLength(1);
    // Not the teacher, not a learner outside the class.
    expect(ctx.mail.map((mail) => mail.to)).toEqual(['an@example.com']);
  });

  it('reminds the class once, 15 minutes before the open time (criterion 2)', async () => {
    await openSession(ctx, fx, { openAt: minutes(20), closeAt: minutes(80) });
    await tick();
    expect(await noticesOf('session.open_soon')).toEqual([]);
    await runFor(6);
    await tick();
    expect(await noticesOf('session.open_soon')).toHaveLength(1);
  });

  it('never tells about a cancelled session', async () => {
    const session = await openSession(ctx, fx, {
      assignAt: minutes(1),
      openAt: minutes(10),
      closeAt: minutes(60),
    });
    await fx.teacher.post(`/api/sessions/${session.id}/cancel`).expect(200);
    await runFor(5);
    expect(await ctx.prisma.notification.count()).toBe(0);
  });

  it('submits an attempt left open a minute past its deadline, with what was saved (criterion 3)', async () => {
    const session = await openSession(ctx, fx);
    const attemptId = await startAttempt(fx, session.id);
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
    const deadline = (await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } }))
      .deadlineAt;

    ctx.clock.set(new Date(deadline.getTime() + 59_000));
    await tick();
    expect((await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).status).toBe(
      'dang_lam',
    );

    ctx.clock.set(new Date(deadline.getTime() + 61_000));
    await tick();
    await tick();
    expect(await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).toMatchObject({
      status: 'da_nop',
      submitMethod: 'may_chu',
      submittedAt: ctx.clock.now(),
      score: 1,
      maxScore: 6.5,
    });
  });

  it('is never more than a minute late with a fake clock going past the marks (criterion 4)', async () => {
    const session = await openSession(ctx, fx, {
      assignAt: minutes(1),
      openAt: minutes(20),
      closeAt: minutes(60),
      durationMinutes: 2,
    });
    const assignAt = new Date(minutes(1));
    const openSoonAt = new Date(new Date(minutes(20)).getTime() - 15 * 60_000);
    const sent = new Map<string, Date>();
    for (let step = 0; step < 6 * 2; step++) {
      ctx.clock.advance(30_000);
      await tick();
      for (const notice of await ctx.prisma.notification.findMany({
        where: { recipientId: fx.learnerId },
      })) {
        if (!sent.has(notice.type)) sent.set(notice.type, ctx.clock.now());
      }
    }
    expect(sent.get('session.assigned')!.getTime() - assignAt.getTime()).toBeLessThanOrEqual(
      60_000,
    );
    expect(sent.get('session.open_soon')!.getTime() - openSoonAt.getTime()).toBeLessThanOrEqual(
      60_000,
    );

    ctx.clock.set(new Date(session.openAt));
    const attemptId = await startAttempt(fx, session.id);
    const deadline = (await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } }))
      .deadlineAt;
    let submittedAt: Date | undefined;
    while (!submittedAt) {
      ctx.clock.advance(30_000);
      await tick();
      const row = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
      if (row.status !== 'dang_lam') submittedAt = ctx.clock.now();
    }
    // Due 60 seconds after the deadline, and done within the next minute.
    expect(submittedAt.getTime() - (deadline.getTime() + 60_000)).toBeLessThanOrEqual(60_000);
  });

  it('never announces a session that has already closed (server down meanwhile)', async () => {
    // Created open, closing a minute later; the server is down until after that.
    await openSession(ctx, fx, { openAt: minutes(-30), closeAt: minutes(1) });
    ctx.clock.advance(2 * 60_000);
    await tick();
    expect(await ctx.prisma.notification.count()).toBe(0);
    expect(ctx.mail).toEqual([]);
  });

  it('sends one notice when two runs happen at the same moment', async () => {
    await openSession(ctx, fx, { openAt: minutes(60), closeAt: minutes(120) });
    await Promise.all([
      ctx.container.sessions.sendDueNotices(),
      ctx.container.sessions.sendDueNotices(),
    ]);
    expect(await noticesOf('session.assigned')).toHaveLength(1);
  });

  it('sends no reminder on top when the session opens within 15 minutes of being assigned', async () => {
    await openSession(ctx, fx, { openAt: minutes(10), closeAt: minutes(60) });
    await runFor(3);
    expect(await noticesOf('session.assigned')).toHaveLength(1);
    expect(await noticesOf('session.open_soon')).toEqual([]);
    expect(ctx.mail).toHaveLength(1);
  });

  it('reminds again when the open time is moved after the reminder', async () => {
    const session = await openSession(ctx, fx, { openAt: minutes(20), closeAt: minutes(80) });
    await runFor(6);
    expect(await noticesOf('session.open_soon')).toHaveLength(1);
    await fx.teacher
      .patch(`/api/sessions/${session.id}`)
      .send({
        title: session.title,
        assignAt: session.assignAt,
        openAt: minutes(60),
        closeAt: minutes(120),
        durationMinutes: session.durationMinutes,
        lateFullTime: session.lateFullTime,
        maxAttempts: session.maxAttempts,
        config: session.config,
      })
      .expect(200);
    await runFor(46);
    expect(await noticesOf('session.open_soon')).toHaveLength(2);
  });

  it('submits the other overdue attempts when one of them fails', async () => {
    const session = await openSession(ctx, fx);
    const good = await startAttempt(fx, session.id);
    const bad = await ctx.prisma.attempt.create({
      data: {
        examSessionId: session.id,
        learnerId: (
          await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'binh@example.com' } })
        ).id,
        permutation: {},
        device: 'may_tinh',
        startedAt: ctx.clock.now(),
        deadlineAt: new Date(ctx.clock.now().getTime() - 60 * 60_000),
      },
    });
    // Due first, and failing: reading its exam throws.
    const service = ctx.container.attempts as unknown as {
      contentOf: (attempt: { id: string }) => Promise<unknown>;
    };
    const original = service.contentOf.bind(service);
    const spy = vi.spyOn(service, 'contentOf').mockImplementation(async (attempt) => {
      if (attempt.id === bad.id) throw new Error('broken exam');
      return original(attempt);
    });
    const failed: string[] = [];
    ctx.clock.advance(47 * 60_000);
    await ctx.container.attempts.submitOverdue((id) => failed.push(id));
    spy.mockRestore();
    expect(failed).toEqual([bad.id]);
    expect((await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: good } })).status).toBe(
      'da_nop',
    );
  });

  it('waits for the pass that is running before it stops', async () => {
    let release: () => void = () => undefined;
    const scheduler = new Scheduler(
      [{ name: 'slow', run: () => new Promise<number>((resolve) => (release = () => resolve(0))) }],
      pino({ level: 'silent' }),
    );
    const first = scheduler.tick();
    // A second tick while the first runs does nothing.
    await scheduler.tick();
    let stopped = false;
    const stopping = scheduler.stop().then(() => (stopped = true));
    await Promise.resolve();
    expect(stopped).toBe(false);
    release();
    await first;
    await stopping;
    expect(stopped).toBe(true);
  });

  it('keeps going when one job fails', async () => {
    const calls: string[] = [];
    const scheduler = new Scheduler(
      [
        {
          name: 'broken',
          run: async () => {
            calls.push('broken');
            throw new Error('boom');
          },
        },
        {
          name: 'fine',
          run: async () => {
            calls.push('fine');
            return 0;
          },
        },
      ],
      pino({ level: 'silent' }),
    );
    await scheduler.tick();
    expect(calls).toEqual(['broken', 'fine']);
  });
});
