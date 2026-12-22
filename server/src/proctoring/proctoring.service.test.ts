import type { SessionConfigInput } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, startAttempt, type ExamFixture } from '../../test/exam-fixture';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);
const proctoring = ctx.container.proctoring;
let fx: ExamFixture;
let attemptId: string;

const learner = () => ({ id: fx.learnerId, role: 'nguoi_hoc' as const });
const event = (type: string, extra: object = {}) => ({
  attemptId,
  type,
  at: '2020-01-01T00:00:00.000Z',
  ...extra,
});
const violations = () =>
  ctx.prisma.violation.findMany({ where: { attemptId }, orderBy: { occurredAt: 'asc' } });
const attempt = () => ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
const rawTypes = (row: { details: unknown }) =>
  (row.details as { events: { type: string }[] }).events.map((raw) => raw.type);

/** Moves the learner to an attempt of a session with its own config. */
async function useSession(config: SessionConfigInput) {
  const session = await openSession(ctx, fx, { title: 'Ca riêng', config });
  await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { status: 'da_nop' } });
  attemptId = await startAttempt(fx, session.id);
}

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
  const session = await openSession(ctx, fx);
  attemptId = await startAttempt(fx, session.id);
});
afterAll(() => ctx.close());

describe('US-31 · receiving browser events', () => {
  it('records an event of the learner’s own attempt, dated by the server', async () => {
    expect(await proctoring.receive(learner(), event('04', { details: { key: 'x' } }))).toBe(true);
    const [row] = await violations();
    expect(row).toMatchObject({
      type: '04',
      occurredAt: ctx.clock.now(),
      details: { events: [{ type: '04', clientAt: '2020-01-01T00:00:00.000Z', key: 'x' }] },
    });
  });

  it('drops phone events entirely unless 11 is selected', async () => {
    expect(await proctoring.receive(learner(), event('11'))).toBe(false);
    expect(await violations()).toEqual([]);
    expect((await attempt()).violationCount).toBe(0);
  });

  it('accepts every type a computer reports', async () => {
    for (const type of ['04', '05', '07', '08', '09', '10']) {
      expect(await proctoring.receive(learner(), event(type))).toBe(true);
    }
    const [row] = await violations();
    expect(rawTypes(row!)).toEqual(['04', '05', '07', '08', '09', '10']);
  });

  it('on a phone, accepts 05 but drops what a phone cannot detect (US-32 criterion 3)', async () => {
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { device: 'dien_thoai' } });
    expect(await proctoring.receive(learner(), event('05'))).toBe(true);
    for (const type of ['04', '07', '08', '09']) {
      expect(await proctoring.receive(learner(), event(type))).toBe(false);
    }
    expect(rawTypes((await violations())[0]!)).toEqual(['05']);
  });

  it('drops a malformed event, a made-up count, and another learner’s attempt', async () => {
    expect(await proctoring.receive(learner(), { attemptId })).toBe(false);
    expect(await proctoring.receive(learner(), event('04', { count: 0, level: 4 }))).toBe(false);
    expect(await proctoring.receive(learner(), event('06'))).toBe(false);
    expect(await proctoring.receive({ id: 'someone-else', role: 'nguoi_hoc' }, event('04'))).toBe(
      false,
    );
    expect(await proctoring.receive(learner(), { ...event('04'), attemptId: 'nope' })).toBe(false);
    expect(await violations()).toEqual([]);
  });

  it('drops events once the attempt is over or past its deadline, or when the session does not proctor', async () => {
    const row = await attempt();
    ctx.clock.set(new Date(row.deadlineAt.getTime() + 1_000));
    expect(await proctoring.receive(learner(), event('04'))).toBe(false);
    ctx.clock.set(row.startedAt);
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { status: 'da_nop' } });
    expect(await proctoring.receive(learner(), event('04'))).toBe(false);

    const session = await openSession(ctx, fx, {
      title: 'Không giám sát',
      config: { proctoring: { enabled: false } },
    });
    attemptId = await startAttempt(fx, session.id);
    expect(await proctoring.receive(learner(), event('04'))).toBe(false);
    expect(await violations()).toEqual([]);
  });

  it('keeps at most 30 events a minute of one attempt, so a script cannot flood the table', async () => {
    await useSession({ proctoring: { countedTypes: ['04'] } });
    for (let index = 0; index < 35; index++) {
      await proctoring.receive(learner(), event('08'));
      ctx.clock.advance(1_000);
    }
    expect((await violations()).flatMap(rawTypes)).toHaveLength(30);
    ctx.clock.advance(61_000);
    expect(await proctoring.receive(learner(), event('08'))).toBe(true);
  });
});

describe('US-38 · camera events', () => {
  it('counts a phone as 11 when selected and gives the learner the phone reason', async () => {
    await useSession({ proctoring: { countedTypes: ['02', '11'] } });
    const toUser = vi.spyOn(ctx.container.realtime, 'toUser');
    expect(await proctoring.receive(learner(), event('11'))).toBe(true);
    expect((await attempt()).violationCount).toBe(1);
    expect(toUser).toHaveBeenCalledWith(
      fx.learnerId,
      'attempt:violation',
      expect.objectContaining({ type: '11', level: 1, count: 1 }),
    );
    toUser.mockRestore();
    const history = await proctoring.violationsOf(learner(), attemptId);
    expect(history.violations).toMatchObject([
      { type: '11', reason: expect.stringContaining('điện thoại') },
    ]);
  });

  it('accepts 01 to 03 from a computer when the session uses the camera', async () => {
    for (const type of ['01', '02', '03']) {
      expect(await proctoring.receive(learner(), event(type))).toBe(true);
    }
    expect(rawTypes((await violations())[0]!)).toEqual(['01', '02', '03']);
  });

  it('accepts 01 and 02 but not 03 from a phone (turned head: computer only)', async () => {
    await useSession({ proctoring: { camera: 'tuy_chon' } });
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { device: 'dien_thoai' } });
    expect(await proctoring.receive(learner(), event('01'))).toBe(true);
    expect(await proctoring.receive(learner(), event('02'))).toBe(true);
    expect(await proctoring.receive(learner(), event('03'))).toBe(false);
    expect(rawTypes((await violations())[0]!)).toEqual(['01', '02']);
  });

  it('drops camera events when the session turns the camera off', async () => {
    await useSession({ proctoring: { camera: 'tat' } });
    for (const type of ['01', '02', '03']) {
      expect(await proctoring.receive(learner(), event(type))).toBe(false);
    }
    expect(await proctoring.receive(learner(), event('04'))).toBe(true);
    expect(rawTypes((await violations())[0]!)).toEqual(['04']);
  });

  it('takes a heartbeat that says whether the camera is on, for G8 (US-41 criterion 3)', async () => {
    await proctoring.heartbeat(learner(), { attemptId, cameraOn: true, faces: 1 });
    expect(await attempt()).toMatchObject({ lastHeartbeatAt: ctx.clock.now(), cameraOn: true });
    await proctoring.heartbeat(learner(), { attemptId, cameraOn: false });
    expect((await attempt()).cameraOn).toBe(false);
    // A heartbeat without the camera's state leaves it as it was.
    await proctoring.heartbeat(learner(), { attemptId, cameraOn: true });
    await proctoring.heartbeat(learner(), { attemptId });
    expect((await attempt()).cameraOn).toBe(true);
  });

  it('keeps the camera off on G8 without a consent to it, whatever the page says', async () => {
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { consentAt: null } });
    await proctoring.heartbeat(learner(), { attemptId, cameraOn: true });
    expect((await attempt()).cameraOn).toBe(false);
  });
});

describe('US-32 · the four-step state machine on the server', () => {
  it('counts four events more than 3 seconds apart as levels 1 to 4, and stops the attempt at 4 (criterion 1)', async () => {
    const toUser = vi.spyOn(ctx.container.realtime, 'toUser');
    for (const type of ['04', '05', '07', '10']) {
      await proctoring.receive(learner(), event(type));
      ctx.clock.advance(4_000);
    }
    const rows = await violations();
    expect(rows.map((row) => [row.type, row.counted, row.level])).toEqual([
      ['04', true, 1],
      ['05', true, 2],
      ['07', true, 3],
      ['10', true, 4],
    ]);
    expect(await attempt()).toMatchObject({
      status: 'bi_dung',
      submitMethod: 'dung_bai',
      violationCount: 3,
      score: 0,
    });
    // The learner hears of each level, and of the stop.
    const notices = toUser.mock.calls.filter(([, name]) => name === 'attempt:violation');
    expect(
      notices.map(([user, , payload]) => [user, (payload as { level: number }).level]),
    ).toEqual([
      [fx.learnerId, 1],
      [fx.learnerId, 2],
      [fx.learnerId, 3],
      [fx.learnerId, 4],
    ]);
    expect(notices[0]![2]).toMatchObject({
      attemptId,
      type: '04',
      count: 1,
      reason: 'Chuyển sang tab khác',
      at: expect.any(String),
    });
    expect(toUser).toHaveBeenCalledWith(fx.learnerId, 'attempt:updated', {
      attemptId,
      status: 'bi_dung',
      count: 3,
    });
    toUser.mockRestore();

    // Nothing more is taken once stopped.
    expect(await proctoring.receive(learner(), event('04'))).toBe(false);
  });

  it('merges events within 3 seconds into one violation, counted once, with every raw event kept (criterion 2)', async () => {
    await proctoring.receive(learner(), event('07'));
    ctx.clock.advance(1_000);
    await proctoring.receive(learner(), event('04'));
    ctx.clock.advance(2_000);
    await proctoring.receive(learner(), event('05'));
    const rows = await violations();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: '07', counted: true, level: 1 });
    expect(rawTypes(rows[0]!)).toEqual(['07', '04', '05']);
    expect((await attempt()).violationCount).toBe(1);
  });

  it('records but never counts a type the teacher turned off (criterion 3)', async () => {
    await useSession({ proctoring: { countedTypes: ['04', '05'] } });
    await proctoring.receive(learner(), event('08'));
    expect((await violations())[0]).toMatchObject({ type: '08', counted: false, level: null });
    expect((await attempt()).violationCount).toBe(0);

    // A counted type joining the group within 3 seconds makes it count.
    ctx.clock.advance(1_000);
    await proctoring.receive(learner(), event('04'));
    expect((await violations())[0]).toMatchObject({ type: '04', counted: true, level: 1 });
    expect((await attempt()).violationCount).toBe(1);
  });

  it('counts by the server only, whatever count the browser claims (criterion 4)', async () => {
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { violationCount: 2 } });
    expect(await proctoring.receive(learner(), event('04', { count: 0 }))).toBe(false);
    await proctoring.receive(learner(), event('04', { details: { count: '0', level: '1' } }));
    expect((await violations())[0]).toMatchObject({ level: 3 });
    expect((await attempt()).violationCount).toBe(3);
  });

  it('ends an attempt at level 3 normally when the learner submits (criterion 5)', async () => {
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { violationCount: 3 } });
    await fx.learner
      .post(`/api/attempts/${attemptId}/submit`)
      .send({ method: 'nguoi_hoc' })
      .expect(200);
    expect(await attempt()).toMatchObject({ status: 'da_nop', submitMethod: 'nguoi_hoc' });
  });

  it('grades what was saved when it stops (criterion 1: "tự nộp phần đã làm")', async () => {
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
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { violationCount: 3 } });
    await proctoring.receive(learner(), event('04'));
    expect(await attempt()).toMatchObject({
      status: 'bi_dung',
      submitMethod: 'dung_bai',
      score: 1,
    });
  });

  it('lets either the submit or the 4th violation win a race, never both', async () => {
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { violationCount: 3 } });
    const [submitted] = await Promise.all([
      fx.learner.post(`/api/attempts/${attemptId}/submit`).send({ method: 'nguoi_hoc' }),
      proctoring.receive(learner(), event('04')),
    ]);
    const row = await attempt();
    if (row.status === 'da_nop') {
      expect(submitted.status).toBe(200);
      expect(await violations()).toEqual([]);
    } else {
      expect(row).toMatchObject({ status: 'bi_dung', submitMethod: 'dung_bai' });
      expect(submitted.status).toBe(409);
    }
  });

  it('ends an attempt at level 3 normally when time runs out (criterion 5)', async () => {
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { violationCount: 3 } });
    const row = await attempt();
    ctx.clock.set(new Date(row.deadlineAt.getTime() + 61_000));
    await ctx.container.attempts.submitOverdue();
    expect(await attempt()).toMatchObject({ status: 'da_nop', submitMethod: 'may_chu' });
  });

  it('takes a burst of events one at a time, without tying up the database pool', async () => {
    const burst = Array.from({ length: 30 }, () => proctoring.receive(learner(), event('04')));
    // Another learner's work goes on meanwhile.
    const save = fx.learner.put(`/api/attempts/${attemptId}/answers`).send({
      answers: [
        {
          questionId: fx.questionIds[0],
          response: { choice: 'a' },
          savedAt: ctx.clock.now().toISOString(),
        },
      ],
    });
    const [saved] = await Promise.all([save, ...burst]);
    expect(saved.status).toBe(200);
    expect(await violations()).toHaveLength(1);
    expect((await attempt()).violationCount).toBe(1);
  });

  it('counts events arriving at the same moment once', async () => {
    await Promise.all([
      proctoring.receive(learner(), event('04')),
      proctoring.receive(learner(), event('07')),
    ]);
    expect(await violations()).toHaveLength(1);
    expect((await attempt()).violationCount).toBe(1);
  });
});

describe('a flood from one account stops before the database', () => {
  it('drops events past 60 a minute from one learner, even for made-up attempts', async () => {
    for (let index = 0; index < 60; index++) {
      await proctoring.receive(learner(), { ...event('04'), attemptId: `nope-${index}` });
    }
    expect(await proctoring.receive(learner(), event('04'))).toBe(false);
    ctx.clock.advance(61_000);
    expect(await proctoring.receive(learner(), event('04'))).toBe(true);
  });

  it('keeps at most 12 heartbeats a minute from one learner', async () => {
    for (let index = 0; index < 12; index++) {
      await proctoring.heartbeat(learner(), { attemptId: 'nope' });
    }
    await proctoring.heartbeat(learner(), { attemptId });
    expect((await attempt()).lastHeartbeatAt).toBeNull();
    ctx.clock.advance(61_000);
    await proctoring.heartbeat(learner(), { attemptId });
    expect((await attempt()).lastHeartbeatAt).toEqual(ctx.clock.now());
  });
});

describe('US-31 criterion 4 · heartbeat and lost signal', () => {
  it('a heartbeat stores the server’s time, only for the learner’s own attempt', async () => {
    ctx.clock.advance(10_000);
    await proctoring.heartbeat(learner(), { attemptId });
    expect((await attempt()).lastHeartbeatAt).toEqual(ctx.clock.now());

    ctx.clock.advance(10_000);
    await proctoring.heartbeat({ id: 'someone-else', role: 'nguoi_hoc' }, { attemptId });
    await proctoring.heartbeat(learner(), { nothing: true });
    expect((await attempt()).lastHeartbeatAt).toEqual(new Date(ctx.clock.now().getTime() - 10_000));
  });

  it('marks the attempt once after more than 30 seconds of silence; the next heartbeat clears it', async () => {
    await proctoring.heartbeat(learner(), { attemptId });
    ctx.clock.advance(30_000);
    expect(await proctoring.detectLostSignals()).toBe(0);

    ctx.clock.advance(1_000);
    expect(await proctoring.detectLostSignals()).toBe(1);
    const lostAt = ctx.clock.now();
    expect((await attempt()).signalLostAt).toEqual(lostAt);
    ctx.clock.advance(30_000);
    expect(await proctoring.detectLostSignals()).toBe(0);
    expect((await attempt()).signalLostAt).toEqual(lostAt);

    await proctoring.heartbeat(learner(), { attemptId });
    expect((await attempt()).signalLostAt).toBeNull();
  });

  it('counts from the start when no heartbeat ever came, and leaves finished attempts alone', async () => {
    ctx.clock.advance(31_000);
    expect(await proctoring.detectLostSignals()).toBe(1);

    const session = await openSession(ctx, fx, { title: 'Ca khác' });
    const other = await startAttempt(fx, session.id);
    await ctx.prisma.attempt.update({ where: { id: other }, data: { status: 'da_nop' } });
    ctx.clock.advance(60_000);
    expect(await proctoring.detectLostSignals()).toBe(0);
  });

  it('runs in the background loop', async () => {
    ctx.clock.advance(31_000);
    await ctx.container.scheduler.tick();
    expect((await attempt()).signalLostAt).toEqual(ctx.clock.now());
  });
});
