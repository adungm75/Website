import { browserTypesOf, heartbeatSchema, proctorEventSchema } from '@app/shared';
import type { AttemptsService } from '../attempts/attempts.service';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import type { EventBudget } from './event-budget';
import type { ProctoringRepository, RawEvent } from './proctoring.repository';

type Actor = Pick<SessionUser, 'id' | 'role'>;

/**
 * How many messages are let through, in a minute: per attempt to the table, and per account
 * before anything is read, so a script with made-up ids cannot keep the database busy either.
 */
export interface ProctoringBudgets {
  /** Events kept for one attempt (30). */
  attempt: EventBudget;
  /** Events from one account, checked first (60). */
  user: EventBudget;
  /** Heartbeats from one account (12: one every 10 seconds, with room for a second tab). */
  heartbeat: EventBudget;
}

/**
 * Browser proctoring (US-31, section 8.7). The page only reports what happened; this service
 * keeps an event when it comes from the learner's own attempt in progress, of a session that
 * proctors, and is a type the attempt's device can detect. Anything else is dropped quietly:
 * the page has nothing to fix, and a forged message learns nothing.
 */
export class ProctoringService {
  constructor(
    private readonly repository: ProctoringRepository,
    private readonly attempts: AttemptsService,
    private readonly budgets: ProctoringBudgets,
    private readonly clock: Clock,
  ) {}

  /** `proctor:event`. @returns whether the event was kept. */
  async receive(actor: Actor, payload: unknown): Promise<boolean> {
    if (!this.budgets.user.take(actor.id)) return false;
    const parsed = proctorEventSchema.safeParse(payload);
    if (!parsed.success) return false;
    const event = parsed.data;
    const found = await this.attempts.forProctoring(actor, event.attemptId);
    if (!found) return false;
    const { attempt, proctoring } = found;
    if (attempt.status !== 'dang_lam' || !proctoring.enabled) return false;
    if (!browserTypesOf(attempt.device).includes(event.type)) return false;
    if (!this.budgets.attempt.take(attempt.id)) return false;
    const raw: RawEvent = { ...event.details, type: event.type, clientAt: event.at };
    await this.repository.recordUncounted(attempt.id, {
      type: event.type,
      occurredAt: this.clock.now(),
      event: raw,
    });
    return true;
  }

  /** `attempt:heartbeat`, every 10 seconds while the exam page is open. */
  async heartbeat(actor: Actor, payload: unknown): Promise<void> {
    if (!this.budgets.heartbeat.take(actor.id)) return;
    const parsed = heartbeatSchema.safeParse(payload);
    if (!parsed.success) return;
    await this.attempts.heartbeat(actor, parsed.data.attemptId);
  }

  /**
   * The background loop (US-31 criterion 4): attempts silent for more than 30 seconds are
   * marked once. @returns how many were marked now.
   */
  async detectLostSignals(): Promise<number> {
    return (await this.attempts.markSignalLost()).length;
  }
}
