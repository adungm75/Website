import { describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../common/clock';
import { OncePerDay } from './once-per-day';

describe('OncePerDay (section 8.5: a daily job in the 30-second loop)', () => {
  it('runs on the first tick, then once per calendar day at the school', async () => {
    const clock = new FakeClock('2026-12-01T01:00:00.000Z'); // 08:00 in Vietnam
    const work = vi.fn(async () => 3);
    const daily = new OncePerDay('Asia/Ho_Chi_Minh', clock, work);
    const noError = () => undefined;

    expect(await daily.run(noError)).toBe(3);
    clock.advance(30_000);
    expect(await daily.run(noError)).toBe(0);
    // 23:59 the same day in Vietnam.
    clock.set('2026-12-01T16:59:00.000Z');
    await daily.run(noError);
    expect(work).toHaveBeenCalledTimes(1);
    // Midnight in Vietnam: a new day.
    clock.set('2026-12-01T17:00:00.000Z');
    await daily.run(noError);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('tries again on the next tick when the work failed', async () => {
    const clock = new FakeClock('2026-12-01T01:00:00.000Z');
    const work = vi.fn(async () => 1).mockRejectedValueOnce(new Error('disk'));
    const daily = new OncePerDay('Asia/Ho_Chi_Minh', clock, work);
    await expect(daily.run(() => undefined)).rejects.toThrow('disk');
    expect(await daily.run(() => undefined)).toBe(1);
  });
});
