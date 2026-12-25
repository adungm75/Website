import type {
  ExamDetail,
  ExamStatus,
  ExamSummary,
  RandomPickResult,
  randomPickSchema,
  updateExamSchema,
} from '@app/shared';
import type { z } from 'zod';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import { prismaErrorCode } from '../common/prisma';
import type { LockedShuffle } from '../common/shuffle';
import type { Prisma } from '../generated/prisma/client';
import type { AttemptQuestion, QuestionsService } from '../questions/questions.service';
import type { ExamItemRow, ExamRow, ExamsRepository } from './exams.repository';

type Actor = Pick<SessionUser, 'id' | 'role'>;
type UpdateExam = z.output<typeof updateExamSchema>;
type RandomPick = z.output<typeof randomPickSchema>;

/** A deadlock is tried again this many times in all before the teacher is asked to save again. */
const SAVE_TRIES = 3;

const invalid = (path: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [{ path, message }]);

/** Adds points in hundredths, so 0.1 + 0.2 is 0.3. */
const sumPoints = (points: number[]) =>
  points.reduce((sum, value) => sum + Math.round(value * 100), 0) / 100;

/**
 * Exams (G6, US-20): questions chosen from the bank of the exam's subject, each with its own
 * points. An exam belongs to its author (and administrators). Once a session of the exam has
 * opened its questions are fixed (section 8.3); the exam can still be duplicated and the copy
 * changed.
 */
export class ExamsService {
  constructor(
    private readonly repository: ExamsRepository,
    private readonly questions: QuestionsService,
    private readonly clock: Clock,
    private readonly shuffler: LockedShuffle,
  ) {}

  async deleteExam(actor: Actor, id: string) {
    await this.owned(actor, id);
    try {
      await this.repository.delete(id);
    } catch (error) {
      if (prismaErrorCode(error) === 'P2003')
        throw new AppError(409, 'CONFLICT', 'Đề này đã có ca thi, chỉ quản trị viên xóa được.');
      throw error;
    }
  }

  // For `DeletionService`, inside its transaction and after its own checks.

  /** The exam; its sessions must be gone already. The questions stay in the bank. */
  deleteRow(id: string, db: Prisma.TransactionClient): Promise<void> {
    return this.repository.delete(id, db);
  }

  reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void> {
    return this.repository.reassign(fromId, toId, db);
  }

  async list(actor: Actor, filter: { subjectId?: string }): Promise<ExamSummary[]> {
    const rows = await this.repository.list({
      ...filter,
      ...(actor.role !== 'quan_tri' && { createdById: actor.id }),
    });
    const started = await this.repository.startedExamIds(
      rows.map((row) => row.id),
      this.clock.now(),
    );
    return rows.map((row) => this.summary(row, started.has(row.id)));
  }

  async get(actor: Actor, id: string): Promise<ExamDetail> {
    return this.detail(actor, await this.owned(actor, id));
  }

  async create(
    actor: Actor,
    input: { subjectId: string; title: string; description?: string },
  ): Promise<ExamDetail> {
    try {
      const row = await this.repository.create({
        subjectId: input.subjectId,
        title: input.title,
        description: input.description || null,
        createdById: actor.id,
        createdAt: this.clock.now(),
      });
      return this.detail(actor, row);
    } catch (error) {
      if (prismaErrorCode(error) === 'P2003') throw invalid('subjectId', 'Môn học không tồn tại.');
      throw error;
    }
  }

  /**
   * An exam made from a draft (US-45), in the transaction that also added its questions. The
   * teacher has just reviewed every question, so it is ready to be scheduled.
   * @returns the id of the new exam.
   */
  async createWithQuestions(
    actor: Actor,
    input: { subjectId: string; title: string; items: ExamItemRow[] },
    db: Prisma.TransactionClient,
  ): Promise<string> {
    const row = await this.repository.create(
      {
        subjectId: input.subjectId,
        title: input.title,
        description: null,
        createdById: actor.id,
        createdAt: this.clock.now(),
        items: input.items,
        status: 'san_sang',
      },
      db,
    );
    return row.id;
  }

  async update(actor: Actor, id: string, input: UpdateExam): Promise<ExamDetail> {
    await this.owned(actor, id);
    await this.save(id, input);
    return this.get(actor, id);
  }

  /**
   * One change of an exam at a time; a session being scheduled waits too. Should MySQL still
   * pick this save as a deadlock victim, it is run again; only after a few tries is the
   * teacher asked to save again.
   */
  private async save(id: string, input: UpdateExam): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.saveInTransaction(id, input);
      } catch (error) {
        // MySQL rolled the whole transaction back: running it again is safe.
        if (prismaErrorCode(error) !== 'P2034') throw error;
        if (attempt === SAVE_TRIES) {
          throw new AppError(
            409,
            'EXAM_BUSY',
            'Đề đang được lưu cùng lúc ở nơi khác. Hãy lưu lại.',
          );
        }
      }
    }
  }

  private async saveInTransaction(id: string, input: UpdateExam): Promise<void> {
    await this.repository.transaction(async (db) => {
      await this.repository.lock(id, db);
      const row = (await this.repository.findById(id, db))!;
      let count = row.questions.length;
      if (input.items) {
        await this.refuseIfStarted(id, db);
        const items = await this.checkItems(row, input.items, db);
        await this.repository.replaceItems(id, items, db);
        count = items.length;
      }
      if ((input.status ?? row.status) === 'san_sang' && count === 0) {
        throw invalid('status', 'Đề cần ít nhất một câu trước khi sẵn sàng.');
      }
      await this.repository.update(
        id,
        {
          ...(input.title !== undefined && { title: input.title }),
          ...(input.description !== undefined && { description: input.description || null }),
          ...(input.status !== undefined && { status: input.status satisfies ExamStatus }),
        },
        db,
      );
    });
  }

  /** N questions of the bank drawn at random, not yet saved: the teacher looks, then saves. */
  async randomPick(actor: Actor, id: string, input: RandomPick): Promise<RandomPickResult> {
    const row = await this.owned(actor, id);
    await this.refuseIfStarted(id);
    const candidates = await this.questions.candidates({
      subjectId: row.subjectId,
      ...(input.chapter && { chapter: input.chapter }),
      ...(input.difficulty && { difficulty: input.difficulty }),
      ...(input.type && { type: input.type }),
      exclude: [...row.questions.map((item) => item.questionId), ...input.exclude],
    });
    if (candidates.length < input.count) {
      const missing = input.count - candidates.length;
      throw new AppError(
        409,
        'NOT_ENOUGH_QUESTIONS',
        `Ngân hàng chỉ có ${candidates.length} câu khớp điều kiện, còn thiếu ${missing} câu.`,
        { wanted: input.count, available: candidates.length, missing },
      );
    }
    const picked = this.shuffler.shuffle(
      candidates.map((questionId) => ({ id: questionId, locked: false })),
    );
    const ids = picked.slice(0, input.count).map((item) => item.id);
    const described = await this.questions.describe(actor, ids);
    return { questions: ids.map((questionId) => described.get(questionId)!.question) };
  }

  /**
   * For scheduling (US-22): the exam, owned by the actor, locked until the transaction ends so
   * its questions cannot change while a session is being created for it (risk 27).
   */
  async lockForSession(
    actor: Actor,
    id: string,
    db: Prisma.TransactionClient,
  ): Promise<{ id: string; title: string; subjectId: string }> {
    await this.owned(actor, id);
    await this.repository.lock(id, db);
    const row = (await this.repository.findById(id, db))!;
    if (!row || row.status !== 'san_sang' || row.questions.length === 0) {
      throw new AppError(
        409,
        'EXAM_NOT_READY',
        'Đề còn ở trạng thái nháp. Hãy đánh dấu đề sẵn sàng trước khi giao.',
      );
    }
    return { id: row.id, title: row.title, subjectId: row.subjectId };
  }

  /** How many questions an exam holds, for the page before an attempt (H3). */
  async questionCount(examId: string): Promise<number> {
    return (await this.repository.findById(examId))!.questions.length;
  }

  /** For an attempt (US-26): the questions of the exam in its order, with their points. */
  async contentForAttempt(
    examId: string,
  ): Promise<{ points: number; question: AttemptQuestion }[]> {
    const row = (await this.repository.findById(examId))!;
    const questions = await this.questions.forAttempt(row.questions.map((item) => item.questionId));
    return row.questions.map((item) => ({
      points: item.points,
      question: questions.get(item.questionId)!,
    }));
  }

  /**
   * For a change of schedule that may open a session now: holds the exam like `lockForSession`,
   * so the exam editor cannot be saving its questions at the same moment.
   */
  async lockExam(id: string, db: Prisma.TransactionClient): Promise<void> {
    await this.repository.lock(id, db);
  }

  /** A new draft with the same questions and points; allowed even when the exam is locked. */
  async duplicate(actor: Actor, id: string): Promise<ExamDetail> {
    const row = await this.owned(actor, id);
    const copy = await this.repository.create({
      subjectId: row.subjectId,
      title: `${row.title} (bản sao)`.slice(0, 200),
      description: row.description,
      createdById: actor.id,
      createdAt: this.clock.now(),
      items: row.questions.map(({ questionId, points }) => ({ questionId, points })),
    });
    return this.detail(actor, copy);
  }

  /**
   * The new list of questions, each checked: questions already in the exam stay allowed even if
   * they have left the bank; a new one must be a live question of the exam's subject. The rows
   * stay locked until the exam is saved, so none of them changes meanwhile.
   */
  private async checkItems(
    row: ExamRow,
    items: { questionId: string; points?: number }[],
    db: Prisma.TransactionClient,
  ): Promise<ExamItemRow[]> {
    const current = new Set(row.questions.map((item) => item.questionId));
    const locked = new Map(
      (
        await this.questions.lockForExam(
          items.map((item) => item.questionId),
          db,
        )
      ).map((q) => [q.id, q]),
    );
    return items.map((item, index) => {
      const question = locked.get(item.questionId);
      const allowed =
        question &&
        (current.has(item.questionId) ||
          (!question.deleted && question.subjectId === row.subjectId));
      if (!allowed) {
        throw invalid(
          `items.${index}.questionId`,
          `Câu thứ ${index + 1} không có trong ngân hàng câu hỏi của môn này.`,
        );
      }
      return { questionId: item.questionId, points: item.points ?? question.defaultPoints };
    });
  }

  private async refuseIfStarted(id: string, db?: Prisma.TransactionClient): Promise<void> {
    const started = await this.repository.startedExamIds([id], this.clock.now(), db);
    if (started.has(id)) {
      throw new AppError(
        409,
        'EXAM_LOCKED',
        'Đề đã có ca thi bắt đầu nên không sửa câu được. Hãy nhân bản đề để sửa trên bản sao.',
      );
    }
  }

  private async owned(actor: Actor, id: string): Promise<ExamRow> {
    const row = await this.repository.findById(id);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy đề thi này.');
    if (row.createdById !== actor.id && actor.role !== 'quan_tri') {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền với đề thi này.');
    }
    return row;
  }

  private summary(row: ExamRow, locked: boolean): ExamSummary {
    return {
      id: row.id,
      used: row._count.sessions > 0,
      subject: row.subject,
      title: row.title,
      status: row.status,
      questionCount: row.questions.length,
      totalPoints: sumPoints(row.questions.map((item) => item.points)),
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
      locked,
    };
  }

  private async detail(actor: Actor, row: ExamRow): Promise<ExamDetail> {
    const [started, described] = await Promise.all([
      this.repository.startedExamIds([row.id], this.clock.now()),
      this.questions.describe(
        actor,
        row.questions.map((item) => item.questionId),
      ),
    ]);
    return {
      ...this.summary(row, started.has(row.id)),
      description: row.description,
      items: row.questions.map((item) => {
        const { question, inBank } = described.get(item.questionId)!;
        return { points: item.points, inBank, question };
      }),
    };
  }
}
