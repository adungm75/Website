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

export function createAttemptLimiter(options: {
  clock: Clock;
  maxFailures: number;
  windowMs: number;
}): AttemptLimiter {
  const { clock, maxFailures, windowMs } = options;
  const failures = new Map<string, number[]>();
  const undecided = new Map<string, number>();

  const recent = (key: string, now: number): number[] =>
    (failures.get(key) ?? []).filter((at) => now - at < windowMs);

  return {
    check(key) {
      const times = recent(key, clock.now().getTime());
      const pending = undecided.get(key) ?? 0;
      if (times.length + pending < maxFailures) return { blocked: false };
      // Only undecided attempts stand in the way: they are settled within moments.
      if (times.length < maxFailures) return { blocked: true, retryAfterMs: 1_000 };
      // The key frees up when enough old failures have left the window.
      const decisive = times[times.length - maxFailures]!;
      return { blocked: true, retryAfterMs: decisive + windowMs - clock.now().getTime() };
    },

    hold(key) {
      undecided.set(key, (undecided.get(key) ?? 0) + 1);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const left = (undecided.get(key) ?? 1) - 1;
        if (left > 0) undecided.set(key, left);
        else undecided.delete(key);
      };
    },

    recordFailure(key) {
      const now = clock.now().getTime();
      for (const tracked of failures.keys()) {
        if (recent(tracked, now).length === 0) failures.delete(tracked);
      }
      failures.set(key, [...recent(key, now), now]);
    },

    reset(key) {
      failures.delete(key);
    },

    size() {
      return failures.size;
    },
  };
}
