import { describe, expect, it } from 'vitest';
import { FakeClock, SystemClock } from './clock';

describe('FakeClock', () => {
  it('stays at the instant it was created with', () => {
    const clock = new FakeClock('2026-11-16T03:00:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-11-16T03:00:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-11-16T03:00:00.000Z');
  });

  it('advance() moves forward by milliseconds', () => {
    const clock = new FakeClock('2026-11-16T03:00:00.000Z');
    clock.advance(30_000);
    expect(clock.now().toISOString()).toBe('2026-11-16T03:00:30.000Z');
    clock.advance(1);
    expect(clock.now().toISOString()).toBe('2026-11-16T03:00:30.001Z');
  });

  it('set() jumps to an absolute instant', () => {
    const clock = new FakeClock('2026-11-16T03:00:00.000Z');
    clock.set(new Date('2027-01-01T00:00:00.000Z'));
    expect(clock.now().getTime()).toBe(Date.UTC(2027, 0, 1));
  });

  it('hands out copies, so callers cannot move the clock by mutating a Date', () => {
    const clock = new FakeClock('2026-11-16T03:00:00.000Z');
    clock.now().setUTCFullYear(1999);
    expect(clock.now().toISOString()).toBe('2026-11-16T03:00:00.000Z');
  });

  it('rejects an invalid start instant instead of silently producing NaN', () => {
    expect(() => new FakeClock('not a date')).toThrow(/invalid/i);
  });
});

describe('SystemClock', () => {
  it('follows the real time', () => {
    const before = Date.now();
    const now = new SystemClock().now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});
