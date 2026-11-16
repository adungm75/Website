import { describe, expect, it } from 'vitest';
import { FakeClock } from '../common/clock';
import { createAttemptLimiter } from './attempt-limiter';

const MINUTE = 60_000;

function setup() {
  const clock = new FakeClock('2026-11-16T03:00:00.000Z');
  const limiter = createAttemptLimiter({ clock, maxFailures: 5, windowMs: 15 * MINUTE });
  return { clock, limiter };
}

describe('attempt limiter (5 failures per 15 minutes)', () => {
  it('lets a key through until it has failed five times', () => {
    const { limiter } = setup();
    for (let i = 0; i < 4; i++) limiter.recordFailure('sign-in:a@example.com');
    expect(limiter.check('sign-in:a@example.com')).toEqual({ blocked: false });
  });

  it('blocks the key after the fifth failure and says how long to wait', () => {
    const { clock, limiter } = setup();
    for (let i = 0; i < 5; i++) {
      limiter.recordFailure('sign-in:a@example.com');
      clock.advance(MINUTE);
    }
    // The oldest failure was 5 minutes ago, so it leaves the window in 10 minutes.
    expect(limiter.check('sign-in:a@example.com')).toEqual({
      blocked: true,
      retryAfterMs: 10 * MINUTE,
    });
  });

  it('unblocks once the oldest failure is 15 minutes old', () => {
    const { clock, limiter } = setup();
    for (let i = 0; i < 5; i++) limiter.recordFailure('otp:+84901234567');
    clock.advance(15 * MINUTE - 1);
    expect(limiter.check('otp:+84901234567').blocked).toBe(true);
    clock.advance(1);
    expect(limiter.check('otp:+84901234567')).toEqual({ blocked: false });
  });

  it('counts only the failures inside the window', () => {
    const { clock, limiter } = setup();
    for (let i = 0; i < 4; i++) limiter.recordFailure('k');
    clock.advance(16 * MINUTE);
    limiter.recordFailure('k');
    expect(limiter.check('k')).toEqual({ blocked: false });
  });

  it('keeps keys apart', () => {
    const { limiter } = setup();
    for (let i = 0; i < 5; i++) limiter.recordFailure('sign-in:a@example.com');
    expect(limiter.check('sign-in:b@example.com')).toEqual({ blocked: false });
  });

  it('forgets the failures of a key after a success', () => {
    const { limiter } = setup();
    for (let i = 0; i < 4; i++) limiter.recordFailure('k');
    limiter.reset('k');
    limiter.recordFailure('k');
    expect(limiter.check('k')).toEqual({ blocked: false });
  });

  it('drops keys whose failures have all expired, so memory does not grow forever', () => {
    const { clock, limiter } = setup();
    limiter.recordFailure('old');
    clock.advance(16 * MINUTE);
    limiter.recordFailure('new');
    expect(limiter.size()).toBe(1);
  });
});
