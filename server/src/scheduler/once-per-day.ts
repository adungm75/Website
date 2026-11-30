import { dayIn } from '@app/shared';
import type { Clock } from '../common/clock';

type Work = (onError: (id: string, error: unknown) => void) => Promise<number>;

/**
 * A job of the 30-second loop that does its work once per calendar day at the school (section
 * 8.5, step 4): on the first tick after the server starts, then on the first tick of each new
 * day. A failed run is tried again on the next tick. The work itself must be safe to repeat.
 */
export class OncePerDay {
  private lastDay: string | null = null;

  constructor(
    private readonly timeZone: string,
    private readonly clock: Clock,
    private readonly work: Work,
  ) {}

  async run(onError: (id: string, error: unknown) => void): Promise<number> {
    const today = dayIn(this.timeZone, this.clock.now());
    if (today === this.lastDay) return 0;
    const done = await this.work(onError);
    this.lastDay = today;
    return done;
  }
}
