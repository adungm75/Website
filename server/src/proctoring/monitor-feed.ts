import type { MonitorEvent } from '@app/shared';
import type { AttemptObserver, ObservedAttempt } from '../attempts/attempt-observer';
import type { Realtime } from '../realtime/relay';

export const MONITOR_EVENT = 'monitor:event';

/** What the proctoring module tells G8 about (US-34, US-36), beside the attempt's own news. */
export interface MonitorNotifier extends AttemptObserver {
  signalLost(attempt: ObservedAttempt, at: Date): void;
  violation(
    attempt: ObservedAttempt,
    at: Date,
    detail: Required<Pick<MonitorEvent, 'type' | 'level' | 'count' | 'reason'>>,
  ): void;
  updated(attempt: ObservedAttempt, at: Date, reason?: string): void;
}

/**
 * Sends what happens in a session to the teachers watching it on G8 (US-34 criterion 2): the
 * room `session:<id>`, joined after the server checked the teacher may watch. Only ids go out;
 * the page already has names from its snapshot.
 */
export class MonitorFeed implements MonitorNotifier {
  constructor(private readonly realtime: Realtime) {}

  transferred(attempt: ObservedAttempt, at: Date) {
    this.realtime.toUser(attempt.learnerId, 'attempt:transferred', { attemptId: attempt.id });
    this.updated(attempt, at, 'đã chuyển phiên làm bài');
  }
  started(attempt: ObservedAttempt, at: Date): void {
    this.send(attempt, 'started', at);
  }

  submitted(attempt: ObservedAttempt, at: Date): void {
    this.send(attempt, 'submitted', at);
  }

  signalLost(attempt: ObservedAttempt, at: Date): void {
    this.send(attempt, 'signal_lost', at);
  }

  /** A counted violation, or the 4th, which stopped the attempt. */
  violation(
    attempt: ObservedAttempt,
    at: Date,
    detail: Required<Pick<MonitorEvent, 'type' | 'level' | 'count' | 'reason'>>,
  ): void {
    this.send(attempt, detail.level >= 4 ? 'stopped' : 'violation', at, detail);
  }

  /** The teacher changed the attempt (dismissed, reopened, extra time; US-36). */
  updated(attempt: ObservedAttempt, at: Date, reason?: string): void {
    this.send(attempt, 'updated', at, reason ? { reason } : {});
  }

  private send(
    attempt: ObservedAttempt,
    kind: MonitorEvent['kind'],
    at: Date,
    detail: Partial<MonitorEvent> = {},
  ): void {
    const event: MonitorEvent = {
      ...detail,
      sessionId: attempt.examSessionId,
      kind,
      attemptId: attempt.id,
      learnerId: attempt.learnerId,
      at: at.toISOString(),
    };
    try {
      this.realtime.toSession(attempt.examSessionId, MONITOR_EVENT, event);
    } catch {
      // Best effort: G8 also refreshes its snapshot over HTTP.
    }
  }
}
