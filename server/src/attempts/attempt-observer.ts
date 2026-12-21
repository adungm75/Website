/** The attempt as observers need it: which session and which learner. */
export interface ObservedAttempt {
  id: string;
  examSessionId: string;
  learnerId: string;
}

/**
 * Told after an attempt changes and the change is committed (Observer, design section 2): the
 * monitor page hears of it at once. Observers must not throw; what they carry is also read again
 * over HTTP.
 */
export interface AttemptObserver {
  transferred?(attempt: ObservedAttempt, at: Date): void;
  started(attempt: ObservedAttempt, at: Date): void;
  submitted(attempt: ObservedAttempt, at: Date): void;
}

/** For services built without a monitor (and tests that do not care). */
export class NoAttemptObserver implements AttemptObserver {
  started(): void {}
  submitted(): void {}
}
