import { afterAll, beforeEach, describe, expect, it } from 'vitest';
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

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
  const session = await openSession(ctx, fx);
  attemptId = await startAttempt(fx, session.id);
});
afterAll(() => ctx.close());

describe('US-31 · receiving browser events', () => {
  it('records an event of the learner’s own attempt, dated by the server, never counted here', async () => {
    expect(await proctoring.receive(learner(), event('04', { details: { key: 'x' } }))).toBe(true);
    const [row] = await violations();
    expect(row).toMatchObject({
      type: '04',
      counted: false,
      level: null,
      occurredAt: ctx.clock.now(),
      details: { events: [{ type: '04', clientAt: '2020-01-01T00:00:00.000Z', key: 'x' }] },
    });
    expect((await attempt()).violationCount).toBe(0);
  });

  it('accepts every type a computer reports', async () => {
    for (const type of ['04', '05', '07', '08', '09', '10']) {
      expect(await proctoring.receive(learner(), event(type))).toBe(true);
    }
    expect((await violations()).map((row) => row.type)).toEqual(
      expect.arrayContaining(['04', '05', '07', '08', '09', '10']),
    );
  });

  it('on a phone, accepts 05 but drops what a phone cannot detect (US-32 criterion 3)', async () => {
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { device: 'dien_thoai' } });
    expect(await proctoring.receive(learner(), event('05'))).toBe(true);
    for (const type of ['04', '07', '08', '09']) {
      expect(await proctoring.receive(learner(), event(type))).toBe(false);
    }
    expect(await violations()).toHaveLength(1);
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

  it('drops events once the attempt is over, or when the session does not proctor', async () => {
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
    for (let index = 0; index < 35; index++) await proctoring.receive(learner(), event('08'));
    expect(await violations()).toHaveLength(30);
    ctx.clock.advance(61_000);
    expect(await proctoring.receive(learner(), event('08'))).toBe(true);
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
