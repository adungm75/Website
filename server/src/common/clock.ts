/**
 * Every service reads the time through a Clock so that exam scheduling, deadlines and the
 * background loop can be tested with a clock the test controls.
 */
export interface Clock {
  now(): Date;
}

/** The real time of the server. */
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

/** A clock that only moves when told to; for tests. */
export class FakeClock implements Clock {
  private currentMs: number;

  constructor(start: Date | string | number) {
    this.currentMs = FakeClock.toMs(start);
  }

  now(): Date {
    return new Date(this.currentMs);
  }

  set(instant: Date | string | number): void {
    this.currentMs = FakeClock.toMs(instant);
  }

  advance(milliseconds: number): void {
    this.currentMs += milliseconds;
  }

  private static toMs(instant: Date | string | number): number {
    const ms = new Date(instant).getTime();
    if (Number.isNaN(ms)) {
      throw new Error(`Invalid instant for FakeClock: ${String(instant)}`);
    }
    return ms;
  }
}
