import type { AttemptsService } from '../attempts/attempts.service';
import type { AuthService } from '../auth/auth.service';
import type { ClassesService } from '../classes/classes.service';
import type { AuditLog } from '../common/audit';
import type { SessionUser } from '../common/authz';
import type { Logger } from '../common/logger';
import type { ExamsService } from '../exams/exams.service';
import type { SessionsService } from '../exams/sessions.service';
import type { Prisma } from '../generated/prisma/client';
import type { DraftsService } from '../imports/drafts.service';
import type { EvidenceService } from '../proctoring/evidence.service';
import type { QuestionsService } from '../questions/questions.service';
import type { Realtime } from '../realtime/relay';

type Actor = Pick<SessionUser, 'id' | 'role'>;

export interface DeletionDeps {
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
  auth: AuthService;
  classes: ClassesService;
  exams: ExamsService;
  sessions: SessionsService;
  attempts: AttemptsService;
  questions: QuestionsService;
  drafts: DraftsService;
  evidence: EvidenceService;
  audit: AuditLog;
  realtime: Pick<Realtime, 'endUser'>;
  logger: Pick<Logger, 'error'>;
}

/**
 * Permanent deletion by an administrator (ADR 0019): a session, class or exam goes with
 * everything below it, down to the evidence photos. Each module deletes its own rows; this
 * service sets the order and keeps them in one transaction with the audit entry. Teachers keep
 * the narrower rule of the classes and exams modules: only what has no session yet.
 */
export class DeletionService {
  constructor(private readonly deps: DeletionDeps) {}

  async deleteSession(actor: Actor, id: string): Promise<void> {
    const { sessions, audit } = this.deps;
    const { title, classroom } = await sessions.get(actor, id);
    await this.run(async (db) => {
      await sessions.lockForAttempt(id, db);
      const attemptIds = await this.deleteSessions([id], db);
      await audit.record(
        {
          actorId: actor.id,
          action: 'session.delete',
          entity: 'session',
          entityId: id,
          details: { title, classroom: classroom.name, attempts: attemptIds.length },
        },
        db,
      );
      return attemptIds;
    });
  }

  async deleteClass(actor: Actor, id: string): Promise<void> {
    const { classes, sessions, audit } = this.deps;
    if (actor.role !== 'quan_tri') return classes.deleteClass(actor, id);
    const [row] = await classes.classesForSessions(actor, [id]);
    await this.run(async (db) => {
      // Scheduling a session locks the class too, so none can appear meanwhile.
      await classes.lockForDeletion(id, db);
      const sessionIds = await sessions.lockAllOf({ classroomId: id }, db);
      const attemptIds = await this.deleteSessions(sessionIds, db);
      await classes.deleteRow(id, db);
      await audit.record(
        {
          actorId: actor.id,
          action: 'class.delete',
          entity: 'class',
          entityId: id,
          details: {
            name: row!.name,
            sessions: sessionIds.length,
            attempts: attemptIds.length,
          },
        },
        db,
      );
      return attemptIds;
    });
  }

  async deleteExam(actor: Actor, id: string): Promise<void> {
    const { exams, sessions, audit } = this.deps;
    if (actor.role !== 'quan_tri') return exams.deleteExam(actor, id);
    const { title } = await exams.get(actor, id);
    await this.run(async (db) => {
      await exams.lockExam(id, db);
      const sessionIds = await sessions.lockAllOf({ examId: id }, db);
      const attemptIds = await this.deleteSessions(sessionIds, db);
      await exams.deleteRow(id, db);
      await audit.record(
        {
          actorId: actor.id,
          action: 'exam.delete',
          entity: 'exam',
          entityId: id,
          details: { title, sessions: sessionIds.length, attempts: attemptIds.length },
        },
        db,
      );
      return attemptIds;
    });
  }

  /**
   * A person's own data goes: sign-ins, consents, memberships, attempts and photos. What they
   * made for others (classes, questions, exams, sessions, drafts) passes to the administrator,
   * so that deleting a teacher never deletes the results of a class.
   */
  async deleteUser(actor: Actor, id: string): Promise<void> {
    const { auth, attempts, classes, questions, exams, sessions, drafts, audit } = this.deps;
    const target = await auth.deletableUser(id);
    await this.run(async (db) => {
      await auth.lockForDeletion(id, db);
      const attemptIds = await attempts.deleteOf({ learnerId: id }, db);
      for (const owner of [classes, questions, exams, sessions, drafts]) {
        await owner.reassign(id, actor.id, db);
      }
      await auth.deleteRow(id, db);
      await audit.record(
        {
          actorId: actor.id,
          action: 'user.delete',
          entity: 'user',
          entityId: id,
          details: { name: target.name, role: target.role, attempts: attemptIds.length },
        },
        db,
      );
      return attemptIds;
    });
    this.deps.realtime.endUser(id);
  }

  private async deleteSessions(ids: string[], db: Prisma.TransactionClient): Promise<string[]> {
    const attemptIds = await this.deps.attempts.deleteOf({ sessionIds: ids }, db);
    await this.deps.sessions.deleteRows(ids, db);
    return attemptIds;
  }

  /** The rows in one transaction, then the photos of the attempts it deleted. */
  private async run(work: (db: Prisma.TransactionClient) => Promise<string[]>): Promise<void> {
    const attemptIds = await this.deps.transaction(work);
    await this.deps.evidence.deleteOfAttempts(attemptIds, (attemptId, error) =>
      this.deps.logger.error(
        { err: error, attemptId },
        'could not delete the photos of a deleted attempt',
      ),
    );
  }
}
