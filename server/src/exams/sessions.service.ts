import {
  sessionConfigSchema,
  SessionSchedule,
  VIOLATION_TYPES,
  type createSessionsSchema,
  type LearnerSession,
  type SessionConfig,
  type SessionState,
  type SessionView,
  type updateSessionSchema,
} from '@app/shared';
import type { z } from 'zod';
import type { AcademicService } from '../academic/academic.service';
import type { ClassesService } from '../classes/classes.service';
import type { AuditLog } from '../common/audit';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import type { Prisma } from '../generated/prisma/client';
import type { NotificationsService } from '../notifications/notifications.service';
import type { ExamsService } from './exams.service';
import type {
  AttemptStats,
  SessionData,
  SessionRow,
  SessionsRepository,
} from './sessions.repository';

type Actor = Pick<SessionUser, 'id' | 'role'>;
type CreateSessions = z.output<typeof createSessionsSchema>;

/** The administrator's proctoring defaults (Q3, US-51); `SettingsService` provides them. */
export interface ProctoringDefaultsSource {
  proctoringDefaults(): Promise<SessionConfig['proctoring']>;
}

/** `{ a: 1, b: undefined }` → `{ a: 1 }`, so a spread keeps what it would overwrite. */
const stripUndefined = <T extends object>(value: T): Partial<T> =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
type UpdateSession = z.output<typeof updateSessionSchema>;

/** What attempts need to know about a session of the learner's class. */
export interface LearnerSessionAccess {
  id: string;
  title: string;
  examId: string;
  classroomId: string;
  classroomName: string;
  subjectName: string;
  openAt: Date;
  closeAt: Date;
  durationMinutes: number;
  lateFullTime: boolean;
  maxAttempts: number;
  config: SessionConfig;
  state: SessionState;
  schedule: SessionSchedule;
  /** When the last attempt must be in, as things stand (`ket_thuc`, section 8.4). */
  endsAt: Date;
}

/** How long before the open time the class is reminded (section 8.5). */
export const OPEN_SOON_MINUTES = 15;

const NO_ATTEMPTS: AttemptStats = { activeAttempts: 0, maxExtraMinutes: 0 };

const invalid = (path: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [{ path, message }]);

/** The same configuration always reads the same: the counted types in their own order. */
function canonicalConfig(config: SessionConfig): SessionConfig {
  const counted = new Set(config.proctoring.countedTypes);
  return {
    ...config,
    proctoring: {
      ...config.proctoring,
      countedTypes: VIOLATION_TYPES.filter((type) => counted.has(type)),
    },
  };
}

/** What a change compares and the log keeps: every field the teacher sets. */
function snapshot(data: SessionData) {
  return {
    title: data.title,
    assignAt: data.assignAt?.toISOString() ?? null,
    openAt: data.openAt.toISOString(),
    closeAt: data.closeAt.toISOString(),
    durationMinutes: data.durationMinutes,
    lateFullTime: data.lateFullTime,
    maxAttempts: data.maxAttempts,
    config: data.config,
  };
}

/**
 * Exam sessions (CA_THI, G7, US-22): an exam given to one class with its own schedule and
 * configuration. A session belongs to the teacher of its class; its state is never stored but
 * read from the server clock (US-21). Every change is logged (`NHAT_KY`).
 */
export class SessionsService {
  constructor(
    private readonly repository: SessionsRepository,
    private readonly exams: ExamsService,
    private readonly classes: ClassesService,
    private readonly academic: AcademicService,
    private readonly audit: AuditLog,
    private readonly clock: Clock,
    private readonly notifications: NotificationsService,
    private readonly defaults: ProctoringDefaultsSource,
  ) {}

  async list(actor: Actor, termId: string): Promise<SessionView[]> {
    const classIds = (await this.classes.listClasses(actor, termId)).map((item) => item.id);
    const rows = await this.repository.list(classIds);
    const stats = await this.repository.attemptStats(rows.map((row) => row.id));
    return rows.map((row) => this.view(row, stats.get(row.id)));
  }

  /**
   * H1 (US-25): the sessions of the classes the learner belongs to now, once assigned. Removed
   * from a class, the learner no longer sees its sessions (US-14 criterion 4).
   */
  async schedule(actor: Actor, termId?: string): Promise<LearnerSession[]> {
    const classes = (await this.classes.listMyClasses(actor)).filter(
      (item) => !termId || item.termId === termId,
    );
    const classOf = new Map(classes.map((item) => [item.id, item]));
    const rows = await this.repository.list(classes.map((item) => item.id));
    const ids = rows.map((row) => row.id);
    const [stats, mine] = await Promise.all([
      this.repository.attemptStats(ids),
      this.repository.attemptsOf(actor.id, ids),
    ]);
    const now = this.clock.now();
    return rows.flatMap((row) => {
      const state = this.timesOf(row).state(now, stats.get(row.id) ?? NO_ATTEMPTS);
      if (state === 'chua_giao') return [];
      return [
        {
          id: row.id,
          title: row.title,
          classroom: { id: row.classroom.id, name: row.classroom.name },
          subjectName: classOf.get(row.classroomId)!.subject.name,
          termId: row.classroom.termId,
          openAt: row.openAt.toISOString(),
          closeAt: row.closeAt.toISOString(),
          durationMinutes: row.durationMinutes,
          state,
          attemptsUsed: mine.get(row.id)?.total ?? 0,
          hasActiveAttempt: (mine.get(row.id)?.active ?? 0) > 0,
          maxAttempts: row.maxAttempts,
        },
      ];
    });
  }

  /**
   * For attempts (US-26): a session of one of the learner's classes, once assigned (before, it
   * does not exist for them). Pass `db` inside the transaction that locks it.
   */
  async forLearner(actor: Actor, id: string): Promise<LearnerSessionAccess> {
    const row = await this.repository.findById(id);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ca thi này.');
    const own = (await this.classes.listMyClasses(actor)).some(
      (item) => item.id === row.classroomId,
    );
    if (!own) throw new AppError(403, 'FORBIDDEN', 'Bạn không thuộc lớp của ca thi này.');
    const access = await this.accessOf(row);
    if (access.state === 'chua_giao') {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ca thi này.');
    }
    return access;
  }

  /**
   * The same session read again inside a transaction, through `db` only: a transaction that
   * waits for another connection while it holds a lock would starve the pool when a whole class
   * presses Start at once. Membership was checked before by `forLearner`.
   */
  async reloadForAttempt(
    access: LearnerSessionAccess,
    db: Prisma.TransactionClient,
  ): Promise<LearnerSessionAccess> {
    return this.accessOf((await this.repository.findById(access.id, db))!, db);
  }

  /**
   * For the learner's own attempt: the session it belongs to, whether or not they are still in
   * the class (an attempt stays theirs).
   */
  async ofAttempt(sessionId: string): Promise<LearnerSessionAccess> {
    return this.accessOf((await this.repository.findById(sessionId))!);
  }

  private async accessOf(
    row: SessionRow,
    db?: Prisma.TransactionClient,
  ): Promise<LearnerSessionAccess> {
    const stats = (await this.repository.attemptStats([row.id], db)).get(row.id) ?? NO_ATTEMPTS;
    const schedule = this.timesOf(row);
    return {
      id: row.id,
      title: row.title,
      examId: row.examId,
      classroomId: row.classroomId,
      classroomName: row.classroom.name,
      subjectName: row.classroom.subject.name,
      openAt: row.openAt,
      closeAt: row.closeAt,
      durationMinutes: row.durationMinutes,
      lateFullTime: row.lateFullTime,
      maxAttempts: row.maxAttempts,
      config: sessionConfigSchema.parse(row.config),
      state: schedule.state(this.clock.now(), stats),
      schedule,
      // The planned end counts every extra minute given, also to attempts already in.
      endsAt: schedule.end(await this.repository.maxExtraMinutes(row.id, db)),
    };
  }

  /**
   * The background loop (US-23, section 8.5): tells each class of a session that has just been
   * assigned, and reminds it 15 minutes before the open time. Every notice is claimed first
   * (with its due condition), so running twice never sends twice; a session that fails is
   * reported through `onError` and the others go on.
   * @returns how many notices went out.
   */
  async sendDueNotices(
    onError: (sessionId: string, error: unknown) => void = () => undefined,
  ): Promise<number> {
    const now = this.clock.now();
    const soon = new Date(now.getTime() + OPEN_SOON_MINUTES * 60_000);
    const assign = await this.repository.dueForAssignNotice(now);
    const openSoon = await this.repository.dueForOpenSoonNotice(now, soon);
    if (assign.length === 0 && openSoon.length === 0) return 0;
    const { timezone } = await this.academic.getSchoolSettings();
    const format = new Intl.DateTimeFormat('vi-VN', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    const at = (date: Date) => format.format(date);
    let sent = 0;
    for (const id of assign) {
      try {
        if (!(await this.repository.claimNotice(id, 'assign', now, soon))) continue;
        // Read again after the claim: the notice says what is true now.
        const row = (await this.repository.findById(id))!;
        // Opening within 15 minutes: this notice says when; no reminder on top of it.
        if (row.openAt <= soon) await this.repository.claimNotice(id, 'openSoon', now, soon);
        await this.notifications.notify(
          await this.classes.recipientsOf(row.classroomId),
          {
            type: 'session.assigned',
            title: `Có ca thi mới: ${row.title}`,
            body: `Lớp ${row.classroom.name}: mở lúc ${at(row.openAt)}, đóng vào thi lúc ${at(row.closeAt)}, làm trong ${row.durationMinutes} phút.`,
            link: `/ca-thi/${row.id}/chuan-bi`,
          },
          { email: true },
        );
        sent++;
      } catch (error) {
        onError(id, error);
      }
    }
    for (const id of openSoon) {
      try {
        if (!(await this.repository.claimNotice(id, 'openSoon', now, soon))) continue;
        const row = (await this.repository.findById(id))!;
        await this.notifications.notify(
          await this.classes.recipientsOf(row.classroomId),
          {
            type: 'session.open_soon',
            title: `Sắp mở: ${row.title}`,
            body: `Ca thi của lớp ${row.classroom.name} mở lúc ${at(row.openAt)}.`,
            link: `/ca-thi/${row.id}/chuan-bi`,
          },
          { email: true },
        );
        sent++;
      } catch (error) {
        onError(id, error);
      }
    }
    return sent;
  }

  /** A transaction other modules join to lock a session while they work on it. */
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.repository.transaction(work);
  }

  /** Holds the session until the transaction ends: two starts at once make one attempt. */
  lockForAttempt(id: string, db: Prisma.TransactionClient): Promise<void> {
    return this.repository.lock(id, db);
  }

  async get(actor: Actor, id: string): Promise<SessionView> {
    const row = await this.owned(actor, id);
    return this.view(row, (await this.repository.attemptStats([id])).get(id));
  }

  /**
   * The proctoring a new session gets: what the request says, over the administrator's
   * defaults (US-51). A session keeps its own copy, so later changes of the defaults never
   * reach it.
   */
  private async withDefaults(config: CreateSessions['config']): Promise<SessionConfig> {
    const defaults = await this.defaults.proctoringDefaults();
    const own = config.proctoring ?? {};
    return {
      ...config,
      proctoring: {
        enabled: own.enabled ?? defaults.enabled,
        camera: own.camera ?? defaults.camera,
        countedTypes: own.countedTypes ?? defaults.countedTypes,
        fullscreen: own.fullscreen ?? defaults.fullscreen,
        thresholds: { ...defaults.thresholds, ...stripUndefined(own.thresholds ?? {}) },
      },
    };
  }

  /** One session per class, all or none (section 8.4). */
  async create(actor: Actor, input: CreateSessions): Promise<SessionView[]> {
    const now = this.clock.now();
    if (input.closeAt <= now) throw invalid('closeAt', 'Giờ đóng đã qua.');
    const classes = await this.classes.classesForSessions(actor, input.classroomIds);
    for (const termId of new Set(classes.map((item) => item.termId))) {
      await this.academic.assertTermOpen(termId);
    }
    const rows = await this.repository.transaction(async (db) => {
      const exam = await this.exams.lockForSession(actor, input.examId, db);
      const other = classes.find((item) => item.subjectId !== exam.subjectId);
      if (other) {
        throw invalid('classroomIds', `Lớp "${other.name}" không học môn của đề này.`);
      }
      const data: SessionData = {
        title: input.title || exam.title,
        assignAt: input.assignAt,
        openAt: input.openAt,
        closeAt: input.closeAt,
        durationMinutes: input.durationMinutes,
        lateFullTime: input.lateFullTime,
        maxAttempts: input.maxAttempts,
        config: canonicalConfig(await this.withDefaults(input.config)),
      };
      const created: SessionRow[] = [];
      for (const item of classes) {
        const row = await this.repository.create(
          { ...data, examId: exam.id, classroomId: item.id, createdById: actor.id, createdAt: now },
          db,
        );
        await this.audit.record(
          {
            actorId: actor.id,
            action: 'session.create',
            entity: 'session',
            entityId: row.id,
            details: snapshot(data),
          },
          db,
        );
        created.push(row);
      }
      return created;
    });
    return rows.map((row) => this.view(row, NO_ATTEMPTS));
  }

  /** Freely before the open time; after it only a later close time (US-22 criterion 4). */
  async update(actor: Actor, id: string, input: UpdateSession): Promise<SessionView> {
    const owned = await this.owned(actor, id);
    const row = await this.repository.transaction(async (db) => {
      // Exam first, then session: the same order as creating, so the two never deadlock.
      await this.exams.lockExam(owned.examId, db);
      await this.repository.lock(id, db);
      const current = (await this.repository.findById(id, db))!;
      const stats = (await this.repository.attemptStats([id], db)).get(id) ?? NO_ATTEMPTS;
      this.refuseIfOver(current, stats);
      await this.academic.assertTermOpen(current.classroom.termId);

      const before = snapshot(this.dataOf(current));
      const next: SessionData = {
        title: input.title,
        assignAt: input.assignAt,
        openAt: input.openAt,
        closeAt: input.closeAt,
        durationMinutes: input.durationMinutes,
        lateFullTime: input.lateFullTime,
        maxAttempts: input.maxAttempts,
        config: canonicalConfig(input.config),
      };
      const after = snapshot(next);
      if (after.closeAt !== before.closeAt && next.closeAt <= this.clock.now()) {
        throw invalid('closeAt', 'Giờ đóng đã qua.');
      }
      if (this.clock.now() >= current.openAt) {
        // Everything but the close time must stay as it is.
        const fixed = (values: typeof before) => JSON.stringify({ ...values, closeAt: null });
        if (fixed(before) !== fixed(after) || next.closeAt < current.closeAt) {
          throw new AppError(
            409,
            'SESSION_STARTED',
            'Ca thi đã mở: chỉ được lùi giờ đóng. Muốn đổi điều khác, hãy hủy ca và lên lịch ca mới.',
          );
        }
      }
      const updated = await this.repository.update(id, next, db);
      // A new open time deserves its own reminder.
      if (next.openAt.getTime() !== current.openAt.getTime()) {
        await this.repository.resetOpenSoon(id, db);
      }
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'session.update',
          entity: 'session',
          entityId: id,
          details: { before, after },
        },
        db,
      );
      return updated;
    });
    return this.get(actor, row.id);
  }

  /** Learners no longer see the Start button; refused once the session has ended. */
  async cancel(actor: Actor, id: string): Promise<SessionView> {
    await this.owned(actor, id);
    await this.repository.transaction(async (db) => {
      await this.repository.lock(id, db);
      const current = (await this.repository.findById(id, db))!;
      this.refuseIfOver(
        current,
        (await this.repository.attemptStats([id], db)).get(id) ?? NO_ATTEMPTS,
      );
      await this.repository.cancel(id, this.clock.now(), db);
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'session.cancel',
          entity: 'session',
          entityId: id,
          details: { title: current.title, classroomId: current.classroomId },
        },
        db,
      );
    });
    return this.get(actor, id);
  }

  // For `DeletionService`, inside its transaction and after its own checks.

  lockAllOf(
    owner: { classroomId: string } | { examId: string },
    db: Prisma.TransactionClient,
  ): Promise<string[]> {
    return this.repository.lockAllOf(owner, db);
  }

  /** The sessions; their attempts must be gone already. */
  deleteRows(ids: string[], db: Prisma.TransactionClient): Promise<void> {
    return this.repository.delete(ids, db);
  }

  reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void> {
    return this.repository.reassign(fromId, toId, db);
  }

  private refuseIfOver(row: SessionRow, stats: AttemptStats): void {
    const state = this.timesOf(row).state(this.clock.now(), stats);
    if (state === 'da_huy') {
      throw new AppError(409, 'SESSION_CANCELLED', 'Ca thi này đã bị hủy.');
    }
    if (state === 'da_ket_thuc') {
      throw new AppError(409, 'SESSION_ENDED', 'Ca thi này đã kết thúc.');
    }
  }

  /** The session, if the actor teaches its class (administrators may open every session). */
  private async owned(actor: Actor, id: string): Promise<SessionRow> {
    const row = await this.repository.findById(id);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ca thi này.');
    try {
      await this.classes.classesForSessions(actor, [row.classroomId]);
    } catch (error) {
      if (error instanceof AppError && error.status === 403) {
        throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền với ca thi này.');
      }
      throw error;
    }
    return row;
  }

  private timesOf(row: SessionRow): SessionSchedule {
    return new SessionSchedule(row);
  }

  private dataOf(row: SessionRow): SessionData {
    return {
      title: row.title,
      assignAt: row.assignAt,
      openAt: row.openAt,
      closeAt: row.closeAt,
      durationMinutes: row.durationMinutes,
      lateFullTime: row.lateFullTime,
      maxAttempts: row.maxAttempts,
      config: canonicalConfig(sessionConfigSchema.parse(row.config)),
    };
  }

  private view(row: SessionRow, stats: AttemptStats = NO_ATTEMPTS): SessionView {
    const schedule = this.timesOf(row);
    const data = this.dataOf(row);
    return {
      id: row.id,
      title: row.title,
      exam: row.exam,
      classroom: { id: row.classroom.id, name: row.classroom.name, termId: row.classroom.termId },
      assignAt: row.assignAt?.toISOString() ?? null,
      openAt: row.openAt.toISOString(),
      closeAt: row.closeAt.toISOString(),
      durationMinutes: row.durationMinutes,
      lateFullTime: row.lateFullTime,
      maxAttempts: row.maxAttempts,
      config: data.config as SessionConfig,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      state: schedule.state(this.clock.now(), stats),
      endsAt: schedule.end(stats.maxExtraMinutes).toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }
}
