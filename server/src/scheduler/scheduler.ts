import type { Logger } from '../common/logger';

/** One job of the loop; it must be safe to run twice (section 8.5). */
export interface ScheduledJob {
  name: string;
  /** @param onError for one item that failed (the others go on); logged with its id. */
  run(onError: (id: string, error: unknown) => void): Promise<number>;
}

/** Every 30 seconds (section 8.5). */
export const TICK_MS = 30_000;

/**
 * The background loop (module `scheduler`, US-23). It only does what has side effects: sending
 * notices, submitting overdue attempts and marking attempts whose signal is lost (US-31). No
 * state of a session is changed by it; states are read from the clock. A job that fails is logged and tried again on the next tick; one
 * failing job does not stop the others.
 */
export class Scheduler {
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly jobs: ScheduledJob[],
    private readonly logger: Logger,
  ) {}

  /** One pass over every job; a pass still running is not started again. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = this.pass();
    try {
      await this.running;
    } finally {
      this.running = undefined;
    }
  }

  start(intervalMs = TICK_MS): void {
    if (this.timer) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), intervalMs);
  }

  /** No new pass; resolves once the one running (if any) is over. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.running;
  }

  private async pass(): Promise<void> {
    for (const job of this.jobs) {
      try {
        const done = await job.run((id, error) =>
          this.logger.error({ err: error, job: job.name, id }, 'scheduled item failed'),
        );
        if (done > 0) this.logger.info({ job: job.name, done }, 'scheduled job done');
      } catch (error) {
        this.logger.error({ err: error, job: job.name }, 'scheduled job failed');
      }
    }
  }
}
