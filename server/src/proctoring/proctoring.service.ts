import {
  browserTypesOf,
  cameraTypesOf,
  cameraUseOf,
  heartbeatSchema,
  proctorEventSchema,
  VIOLATION_LABELS,
  type AttemptUpdated,
  type AttemptViolations,
  type Device,
  type ProctorEvent,
  type ProctorType,
  type SessionConfig,
  type ViolationNotice,
  type ViolationType,
} from '@app/shared';
import { examKey, type AttemptsService } from '../attempts/attempts.service';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import type { Realtime } from '../realtime/relay';
import { AttemptQueue } from './attempt-queue';
import type { EventBudget } from './event-budget';
import type { MonitorNotifier } from './monitor-feed';
import type { RedAlerts } from './teacher-alerts';
import type { ProctoringRepository, RawEvent } from './proctoring.repository';
import type { ViolationDecision, ViolationStateMachine } from './violation-state-machine';

type Actor = Pick<SessionUser, 'id' | 'role' | 'sessionId'>;

/**
 * What the attempt's page can report: its browser's types, and the camera's when it is used and
 * the learner's consent let it run when the attempt started (US-40).
 */
function detectable(
  attempt: { device: Device; consentAt: Date | null },
  proctoring: SessionConfig['proctoring'],
): ProctorType[] {
  const { device } = attempt;
  const cameraOn = attempt.consentAt !== null && cameraUseOf(proctoring, device) !== 'off';
  return [...(cameraOn ? cameraTypesOf(device) : []), ...browserTypesOf(device)];
}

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
 * Proctoring (US-31, US-32; sections 8.7, 8.8). The page only reports what happened; this
 * service keeps an event when it comes from the learner's own attempt in progress, of a session
 * that proctors, and is a type the attempt's device can detect. Anything else is dropped
 * quietly: the page has nothing to fix, and a forged message learns nothing. What counts, and
 * at which level, is decided here alone by the state machine, with the attempt row locked.
 */
export class ProctoringService {
  constructor(
    private readonly repository: ProctoringRepository,
    private readonly attempts: AttemptsService,
    private readonly budgets: ProctoringBudgets,
    private readonly machine: ViolationStateMachine,
    private readonly queue: AttemptQueue,
    private readonly realtime: Realtime,
    private readonly feed: MonitorNotifier,
    private readonly alerts: RedAlerts,
    private readonly clock: Clock,
  ) {}

  /** Whether an event was kept, for callers that do not need its violation (tests, tools). */
  async receive(actor: Actor, payload: unknown): Promise<boolean> {
    return (await this.accept(actor, payload)) !== null;
  }

  /**
   * `proctor:event`, answered with the violation the event went into, so that the page can send
   * its photo for it (US-39). @returns null when the event was dropped.
   */
  async accept(actor: Actor, payload: unknown): Promise<string | null> {
    if (!this.budgets.user.take(actor.id)) return null;
    const parsed = proctorEventSchema.safeParse(payload);
    if (!parsed.success) return null;
    const event = parsed.data;
    const key = actor.sessionId ? examKey(actor, event.tab) : undefined;
    const found = await this.attempts.forProctoring(actor, event.attemptId);
    if (!found) return null;
    const { attempt, proctoring } = found;
    if (key && key !== attempt.activeKey) return null;
    if (attempt.status !== 'dang_lam' || !proctoring.enabled) return null;
    if (event.type === '11' && !proctoring.phoneDetection) return null;
    if (!detectable(attempt, proctoring).includes(event.type)) return null;
    if (!this.budgets.attempt.take(attempt.id)) return null;
    const outcome = await this.queue.run(attempt.id, () =>
      this.record(attempt.id, event, proctoring, key),
    );
    if (outcome === AttemptQueue.DROPPED || !outcome) return null;
    try {
      this.announce(attempt, event, outcome);
      if (event.type === '11' && !outcome.decision.counted)
        this.feed.updated(attempt, outcome.at, 'camera phát hiện điện thoại, cần giám thị xem xét');
    } catch {
      // Best effort: the violation is stored, and the page reads it again over HTTP.
    }
    return outcome.violationId;
  }

  /** `GET /api/attempts/:id/violations`: what the learner was counted for (US-33, H4). */
  async violationsOf(actor: Actor, attemptId: string): Promise<AttemptViolations> {
    await this.attempts.requireOwn(actor, attemptId);
    const rows = await this.repository.countedOf(attemptId);
    return {
      violations: rows.map((row) => {
        const type = row.type as ViolationType;
        return {
          id: row.id,
          type,
          level: row.level ?? 1,
          reason: VIOLATION_LABELS[type],
          at: row.occurredAt.toISOString(),
          hasEvidence: row.evidencePath !== null,
        };
      }),
    };
  }

  /** `attempt:heartbeat`, every 10 seconds while the exam page is open. */
  async heartbeat(actor: Actor, payload: unknown): Promise<void> {
    if (!this.budgets.heartbeat.take(actor.id)) return;
    const parsed = heartbeatSchema.safeParse(payload);
    if (!parsed.success) return;
    await this.attempts.heartbeat(
      actor,
      parsed.data.attemptId,
      parsed.data.cameraOn,
      actor.sessionId ? examKey(actor, parsed.data.tab) : undefined,
    );
  }

  /**
   * Applies the state machine under the attempt's lock: checked again there, an attempt that was
   * submitted, stopped or ran out of time meanwhile takes nothing more.
   */
  private record(
    attemptId: string,
    event: ProctorEvent,
    proctoring: SessionConfig['proctoring'],
    key?: string,
  ): Promise<{ violationId: string; decision: ViolationDecision; at: Date } | null> {
    const raw: RawEvent = { ...event.details, type: event.type, clientAt: event.at };
    return this.attempts.underViolationLock(attemptId, async (attempt, control, db) => {
      const now = this.clock.now();
      if (key && key !== attempt.activeKey) return null;
      if (attempt.status !== 'dang_lam' || now > attempt.deadlineAt) return null;
      const open = await this.repository.latestOpen(attemptId, db);
      const decision = this.machine.apply(
        { count: attempt.violationCount, open },
        { type: event.type, at: now },
        proctoring.countedTypes,
      );
      let violationId: string;
      if (decision.mergeInto) {
        violationId = decision.mergeInto;
        await this.repository.merge(
          violationId,
          {
            event: raw,
            ...(decision.newlyCounted
              ? { counts: { type: event.type, level: decision.level! } }
              : {}),
          },
          db,
        );
      } else {
        violationId = await this.repository.create(
          attemptId,
          {
            type: event.type,
            occurredAt: now,
            counted: decision.counted,
            level: decision.level,
            event: raw,
          },
          db,
        );
      }
      if (decision.newlyCounted) await control.setViolationCount(decision.count);
      if (decision.stop) await control.stop(now);
      return { violationId, decision, at: now };
    });
  }

  /** After the commit: the learner sees each counted violation at once (US-33). */
  private announce(
    attempt: { id: string; examSessionId: string; learnerId: string },
    event: ProctorEvent,
    outcome: { violationId: string; decision: ViolationDecision; at: Date },
  ): void {
    const { decision } = outcome;
    if (!decision.newlyCounted) return;
    const { id: attemptId, learnerId } = attempt;
    const notice: ViolationNotice = {
      attemptId,
      violationId: outcome.violationId,
      type: event.type,
      level: decision.level!,
      count: decision.count,
      reason: VIOLATION_LABELS[event.type],
      at: outcome.at.toISOString(),
    };
    this.realtime.toUser(learnerId, 'attempt:violation', notice);
    // The teacher of the class, even away from G8 (US-37): red alert and stop.
    if (notice.level >= 3) {
      this.alerts.raise(attempt, { level: notice.level, reason: notice.reason, at: outcome.at });
    }
    // And the teachers watching G8 (US-34).
    this.feed.violation(attempt, outcome.at, {
      type: event.type,
      level: notice.level,
      count: notice.count,
      reason: notice.reason,
    });
    if (decision.stop) {
      const updated: AttemptUpdated = { attemptId, status: 'bi_dung', count: decision.count };
      this.realtime.toUser(learnerId, 'attempt:updated', updated);
    }
  }

  /**
   * The background loop (US-31 criterion 4): attempts silent for more than 30 seconds are
   * marked once. @returns how many were marked now.
   */
  async detectLostSignals(): Promise<number> {
    const marked = await this.attempts.markSignalLost();
    const at = this.clock.now();
    for (const attempt of marked) this.feed.signalLost(attempt, at);
    return marked.length;
  }
}
