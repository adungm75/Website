import type { Clock } from '../common/clock';

/**
 * At most `limit` messages per key (an attempt or an account) per `windowMs`, kept in memory:
 * a page sends a few a minute, so more than that is a script, and the rest is dropped. Lost on
 * restart, which only gives a fresh budget.
 */
export class EventBudget {
  private readonly windows = new Map<string, { startedAt: number; used: number }>();

  constructor(
    private readonly clock: Clock,
    private readonly limit = 30,
    private readonly windowMs = 60_000,
  ) {}

  /** Takes one message from the key's budget; false when it is spent. */
  take(key: string): boolean {
    const now = this.clock.now().getTime();
    this.forgetOld(now);
    const window = this.windows.get(key);
    if (!window || now - window.startedAt >= this.windowMs) {
      this.windows.set(key, { startedAt: now, used: 1 });
      return true;
    }
    if (window.used >= this.limit) return false;
    window.used++;
    return true;
  }

  /** Keeps the map from growing with attempts long over. */
  private forgetOld(now: number): void {
    if (this.windows.size < 1000) return;
    for (const [id, window] of this.windows) {
      if (now - window.startedAt >= this.windowMs) this.windows.delete(id);
    }
  }
}
