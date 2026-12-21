import {
  signalLost,
  VIOLATION_LABELS,
  type MonitorEvent,
  type MonitorLearner,
  type MonitorSnapshot,
  type MonitorViolation,
  type ViolationType,
} from '@app/shared';
import type { AttemptsService } from '../attempts/attempts.service';
import type { MonitorAttemptRow } from '../attempts/attempts.repository';
import type { ClassesService } from '../classes/classes.service';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import type { ExamsService } from '../exams/exams.service';
import type { SessionsService } from '../exams/sessions.service';
import type { ProctoringRepository } from './proctoring.repository';

type Actor = Pick<SessionUser, 'id' | 'role'>;

/** How many recent events G8 opens with. */
const RECENT_EVENTS = 30;

/**
 * The teacher's live monitor (G8, US-34). Only the teacher of the session's class, or an
 * administrator, may watch it: `SessionsService.get` refuses everyone else.
 */
export class MonitorService {
  constructor(
    private readonly repository: ProctoringRepository,
    private readonly sessions: SessionsService,
    private readonly classes: ClassesService,
    private readonly attempts: AttemptsService,
    private readonly exams: ExamsService,
    private readonly clock: Clock,
  ) {}

  /** `GET /api/sessions/:id/monitor`. */
  async snapshot(actor: Actor, sessionId: string): Promise<MonitorSnapshot> {
    const session = await this.sessions.get(actor, sessionId);
    const classroom = await this.classes.getClass(actor, session.classroom.id);
    const latest = new Map<string, MonitorAttemptRow>();
    for (const attempt of await this.attempts.ofSession(sessionId)) {
      const before = latest.get(attempt.learnerId);
      if (!before || attempt.attemptNo > before.attemptNo) latest.set(attempt.learnerId, attempt);
    }
    const now = this.clock.now();
    const learners: MonitorLearner[] = classroom.members.map((member) =>
      this.learnerOf(member, latest.get(member.id), now),
    );
    const recent = await this.repository.recentOfSession(sessionId, RECENT_EVENTS);
    return {
      session: {
        id: session.id,
        title: session.title,
        classroomName: session.classroom.name,
        openAt: session.openAt,
        closeAt: session.closeAt,
        durationMinutes: session.durationMinutes,
        lateFullTime: session.lateFullTime,
        state: session.state,
        camera: session.config.proctoring.camera,
      },
      serverTime: now.toISOString(),
      questionCount: await this.exams.questionCount(session.exam.id),
      learners,
      events: recent.map((row): MonitorEvent => {
        const type = row.type as ViolationType;
        const level = row.level ?? 1;
        return {
          sessionId,
          kind: level >= 4 ? 'stopped' : 'violation',
          attemptId: row.attempt.id,
          learnerId: row.attempt.learnerId,
          at: row.occurredAt.toISOString(),
          type,
          level,
          count: Math.min(level, 3),
          reason: VIOLATION_LABELS[type],
        };
      }),
    };
  }

  /** For G9 (US-50): counted violations of a session; the caller checks the teacher may see it. */
  countedOfSession(sessionId: string) {
    return this.repository.countedOfSession(sessionId);
  }

  /** For the report of a term (US-50): standing violations per session, already checked. */
  standingBySession(sessionIds: string[]): Promise<Map<string, number>> {
    return this.repository.standingBySession(sessionIds);
  }

  /** `GET /api/monitor/attempts/:id/violations`: the whole log, newest first (criterion 4). */
  async violationsOf(actor: Actor, attemptId: string): Promise<{ violations: MonitorViolation[] }> {
    const attempt = await this.attempts.byId(attemptId);
    await this.sessions.get(actor, attempt.examSessionId);
    const rows = await this.repository.allOf(attemptId);
    return {
      violations: rows.map((row) => {
        const type = row.type as ViolationType;
        const events = (row.details as { events?: unknown[] } | null)?.events ?? [];
        return {
          id: row.id,
          type,
          reason: VIOLATION_LABELS[type],
          counted: row.counted,
          level: row.level,
          handling: row.handling,
          dismissReason: row.dismissReason,
          at: row.occurredAt.toISOString(),
          eventCount: events.length,
          hasEvidence: row.evidencePath !== null,
        };
      }),
    };
  }

  /** Whether a socket may join the session's room (`monitor:join`). */
  async canWatch(actor: Actor, sessionId: string): Promise<boolean> {
    if (actor.role !== 'nguoi_day' && actor.role !== 'quan_tri') return false;
    try {
      await this.sessions.get(actor, sessionId);
      return true;
    } catch (error) {
      if (error instanceof AppError) return false;
      throw error;
    }
  }

  private learnerOf(
    member: { id: string; name: string; code: string | null },
    attempt: MonitorAttemptRow | undefined,
    now: Date,
  ): MonitorLearner {
    if (!attempt) {
      return {
        learnerId: member.id,
        name: member.name,
        code: member.code,
        attemptId: null,
        status: 'chua_vao',
        device: null,
        cameraOn: false,
        answered: 0,
        violationCount: 0,
        signalLost: false,
        lastSeenAt: null,
        startedAt: null,
        submittedAt: null,
        deadlineAt: null,
      };
    }
    const working = attempt.status === 'dang_lam';
    return {
      learnerId: member.id,
      name: member.name,
      code: member.code,
      attemptId: attempt.id,
      status: attempt.status,
      device: attempt.device,
      ...(Array.isArray(attempt.transfers) && {
        transfers: attempt.transfers as MonitorLearner['transfers'],
      }),
      cameraOn: attempt.cameraOn,
      answered: attempt.answered,
      violationCount: attempt.violationCount,
      signalLost: working && (attempt.signalLostAt !== null || signalLost(attempt, now)),
      lastSeenAt: (attempt.lastHeartbeatAt ?? attempt.startedAt).toISOString(),
      startedAt: attempt.startedAt.toISOString(),
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
      deadlineAt: attempt.deadlineAt.toISOString(),
    };
  }
}
