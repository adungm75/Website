import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';

/** Key under which the failed attempts of one account (e-mail or phone number) are counted. */
export const attemptKey = (kind: 'password' | 'code' | 'send', identifier: string) =>
  `${kind}:${identifier}`;

/** The 429 answered while an account is locked. */
export function lockedError(retryAfterMs: number): AppError {
  const minutes = Math.ceil(retryAfterMs / 60_000);
  return new AppError(
    429,
    'RATE_LIMITED',
    `Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau ${minutes} phút.`,
    { retryAfterSeconds: Math.ceil(retryAfterMs / 1000) },
  );
}

/** The 429 answered when too many codes were asked for one address or number. */
export function tooManySendsError(retryAfterMs: number): AppError {
  const minutes = Math.ceil(retryAfterMs / 60_000);
  return new AppError(
    429,
    'RATE_LIMITED',
    `Bạn đã yêu cầu mã quá nhiều lần. Vui lòng thử lại sau ${minutes} phút.`,
    { retryAfterSeconds: Math.ceil(retryAfterMs / 1000) },
  );
}

export type AttemptCheck = { blocked: false } | { blocked: true; retryAfterMs: number };

/**
 * Counts *failed* attempts per key (an email, a phone number) in a sliding window, so that
 * guessing a password or an OTP is cut off after a few tries (section 8.1: 5 per 15 minutes).
 * The built-in limiter of Better Auth counts requests per IP address instead, which neither
 * follows an account across addresses nor tells a wrong password from a right one.
 *
 * State lives in memory: the system runs as a single server process (section 8.5), and losing
 * the counters on a restart only gives an attacker a handful of extra guesses.
 */
export interface AttemptLimiter {
  /** Blocked when the failures plus the attempts still being decided reach the limit. */
  check(key: string): AttemptCheck;
  /**
   * Marks an attempt as undecided until the returned function is called. Without it, a burst of
   * parallel guesses would all pass `check` before the first failure was recorded.
   */
  hold(key: string): () => void;
  recordFailure(key: string): void;
  /** Call after a success: earlier typos must not count against the next sign-in. */
  reset(key: string): void;
  /** Number of keys currently tracked. */
  size(): number;
}

export class InMemoryAttemptLimiter implements AttemptLimiter {
  private readonly failures = new Map<string, number[]>();
  private readonly undecided = new Map<string, number>();

  constructor(
    private readonly clock: Clock,
    private readonly maxFailures: number,
    private readonly windowMs: number,
  ) {}

  check(key: string): AttemptCheck {
    const times = this.recent(key, this.clock.now().getTime());
    const pending = this.undecided.get(key) ?? 0;
    if (times.length + pending < this.maxFailures) return { blocked: false };
    // Only undecided attempts stand in the way: they are settled within moments.
    if (times.length < this.maxFailures) return { blocked: true, retryAfterMs: 1_000 };
    // The key frees up when enough old failures have left the window.
    const decisive = times[times.length - this.maxFailures]!;
    return {
      blocked: true,
      retryAfterMs: decisive + this.windowMs - this.clock.now().getTime(),
    };
  }

  hold(key: string): () => void {
    this.undecided.set(key, (this.undecided.get(key) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.undecided.get(key) ?? 1) - 1;
      if (left > 0) this.undecided.set(key, left);
      else this.undecided.delete(key);
    };
  }

  recordFailure(key: string): void {
    const now = this.clock.now().getTime();
    for (const tracked of this.failures.keys()) {
      if (this.recent(tracked, now).length === 0) this.failures.delete(tracked);
    }
    this.failures.set(key, [...this.recent(key, now), now]);
  }

  reset(key: string): void {
    this.failures.delete(key);
  }

  size(): number {
    return this.failures.size;
  }

  private recent(key: string, now: number): number[] {
    return (this.failures.get(key) ?? []).filter((at) => now - at < this.windowMs);
  }
}
