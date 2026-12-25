import {
  joinQuestion,
  splitQuestion,
  type AnswerKey,
  type BankQuestion,
  type BankQuestionList,
  type QuestionContent,
  type QuestionDraft,
  type QuestionSource,
  type QuestionValidator,
  type StoredQuestion,
} from '@app/shared';
import type { AuditLog } from '../common/audit';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import { prismaErrorCode } from '../common/prisma';
import type { AnswerScrambler } from './answer-scrambler';
import type { Prisma } from '../generated/prisma/client';
import type {
  CandidateFilter,
  LockedQuestion,
  QuestionFilter,
  QuestionRow,
  QuestionsRepository,
} from './questions.repository';

type Actor = Pick<SessionUser, 'id' | 'role'>;

/** A question as an attempt holds it: shown part and answer key, both from CAU_HOI. */
export type AttemptQuestion = { id: string } & Pick<
  StoredQuestion,
  'type' | 'content' | 'answerKey'
>;

const isAuthor = (actor: Actor, row: QuestionRow) =>
  row.createdById === actor.id || actor.role === 'quan_tri';

/** A stored row back into the common shape, with what the teacher may do with it. */
function toBankQuestion(actor: Actor, row: QuestionRow): BankQuestion {
  const draft = joinQuestion({
    type: row.type,
    content: row.content as QuestionContent,
    answerKey: row.answerKey as AnswerKey,
    defaultPoints: row.defaultPoints,
    ...(row.chapter !== null && { chapter: row.chapter }),
    ...(row.difficulty !== null && { difficulty: row.difficulty }),
  });
  return {
    id: row.id,
    subjectId: row.subjectId,
    source: row.source,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    canEdit: isAuthor(actor, row) && row._count.examQuestions === 0,
    examCount: row._count.examQuestions,
    draft,
  };
}

const missingSubject = () =>
  new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [
    { path: 'subjectId', message: 'Môn học không tồn tại.' },
  ]);

/**
 * The question bank (G3, US-17). The bank of a subject is shared by every teacher; a question
 * is changed or deleted by its author (or an administrator) only, and never once an exam uses it.
 */
export class QuestionsService {
  constructor(
    private readonly repository: QuestionsRepository,
    private readonly audit: AuditLog,
    private readonly clock: Clock,
    private readonly validator: QuestionValidator,
    private readonly scrambler: AnswerScrambler,
  ) {}

  async list(actor: Actor, filter: QuestionFilter): Promise<BankQuestionList> {
    const [{ items, total }, chapters] = await Promise.all([
      this.repository.list(filter),
      this.repository.chapters(filter.subjectId),
    ]);
    return {
      items: items.map((row) => toBankQuestion(actor, row)),
      total,
      page: filter.page,
      pageSize: filter.pageSize,
      chapters,
    };
  }

  async get(actor: Actor, id: string): Promise<BankQuestion> {
    return toBankQuestion(actor, await this.existing(id));
  }

  /** @param force adds the question even though the subject has one with the same stem. */
  async create(
    actor: Actor,
    input: { subjectId: string; draft: QuestionDraft; force?: boolean },
  ): Promise<BankQuestion> {
    if (!input.force) await this.refuseDuplicate(input.subjectId, input.draft);
    try {
      const row = await this.repository.create({
        ...splitQuestion(this.scrambler.scramble(input.draft)),
        subjectId: input.subjectId,
        source: 'soan_tay',
        createdById: actor.id,
        createdAt: this.clock.now(),
      });
      return toBankQuestion(actor, row);
    } catch (error) {
      if (prismaErrorCode(error) === 'P2003') throw missingSubject();
      throw error;
    }
  }

  /**
   * Questions of an import or of the AI assistant, already checked, added in the transaction of
   * "Tạo đề" (US-45). Their choices are scrambled like those typed in G3.
   * @returns the ids of the new questions, in the order given.
   */
  async createMany(
    actor: Actor,
    input: { subjectId: string; drafts: QuestionDraft[]; source: QuestionSource },
    db: Prisma.TransactionClient,
  ): Promise<string[]> {
    const ids: string[] = [];
    for (const draft of input.drafts) {
      const row = await this.repository.create(
        {
          ...splitQuestion(this.scrambler.scramble(draft)),
          subjectId: input.subjectId,
          source: input.source,
          createdById: actor.id,
          createdAt: this.clock.now(),
        },
        db,
      );
      ids.push(row.id);
    }
    return ids;
  }

  /** Stems of the bank of a subject, for the duplicate warnings of a draft. */
  bankStems(subjectId: string): Promise<{ id: string; stem: string }[]> {
    return this.repository.stems(subjectId);
  }

  async update(
    actor: Actor,
    id: string,
    input: { draft: QuestionDraft; force?: boolean },
  ): Promise<BankQuestion> {
    const row = await this.editable(actor, id);
    if (!input.force) await this.refuseDuplicate(row.subjectId, input.draft, id);
    const stored = splitQuestion(this.scrambler.scramble(input.draft));
    const updated = await this.repository.transaction(async (db) => {
      // An exam taking the question in at this moment holds a shared lock on it: wait for it,
      // then look again, so a question never changes once an exam holds it.
      await this.repository.lockForUpdate(id, db);
      if ((await this.repository.examCount(id, db)) > 0) throw this.inUse();
      return this.repository.update(id, stored, db);
    });
    return toBankQuestion(actor, updated);
  }

  // ---- For exams (US-20) -----------------------------------------------------

  /** Questions by id as a teacher sees them, with whether each is still in the bank. */
  async describe(
    actor: Actor,
    ids: string[],
  ): Promise<Map<string, { question: BankQuestion; inBank: boolean }>> {
    const rows = await this.repository.findMany(ids);
    return new Map(
      rows.map((row) => [
        row.id,
        { question: toBankQuestion(actor, row), inBank: row.deletedAt === null },
      ]),
    );
  }

  /**
   * For an attempt (US-26): the stored questions, deleted ones too since an exam keeps them.
   * Their answer keys stay on the server, for grading.
   */
  async forAttempt(ids: string[]): Promise<Map<string, AttemptQuestion>> {
    const rows = await this.repository.findMany(ids);
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          type: row.type,
          content: row.content as QuestionContent,
          answerKey: row.answerKey as AnswerKey,
        },
      ]),
    );
  }

  /** Ids of the live questions of a subject that match a random draw. */
  candidates(filter: CandidateFilter): Promise<string[]> {
    return this.repository.candidateIds(filter);
  }

  /** Reads the questions an exam is about to hold and keeps them unchanged until it commits. */
  lockForExam(ids: string[], db: Prisma.TransactionClient): Promise<LockedQuestion[]> {
    return this.repository.lockShared(ids, db);
  }

  /** Soft delete: the question leaves the bank, exams and attempts that use it stay whole. */
  async delete(actor: Actor, id: string): Promise<void> {
    const row = await this.existing(id);
    if (!isAuthor(actor, row)) throw this.notAuthor();
    await this.repository.transaction(async (db) => {
      if (!(await this.repository.softDelete(id, this.clock.now(), db))) {
        throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy câu hỏi này.');
      }
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'question.delete',
          entity: 'question',
          entityId: id,
          details: { stem: row.stem },
        },
        db,
      );
    });
  }

  /** 409 `DUPLICATE_QUESTION` when the subject already has the same stem (section 7.2). */
  private async refuseDuplicate(
    subjectId: string,
    draft: QuestionDraft,
    exceptId?: string,
  ): Promise<void> {
    const bank = (await this.repository.stems(subjectId)).filter((item) => item.id !== exceptId);
    const [warning] = this.validator.findDuplicates([draft], bank);
    if (!warning || !('bankQuestionId' in warning.duplicateOf)) return;
    const { bankQuestionId } = warning.duplicateOf;
    const original = bank.find((item) => item.id === bankQuestionId)!;
    throw new AppError(
      409,
      'DUPLICATE_QUESTION',
      'Ngân hàng của môn này đã có câu cùng nội dung.',
      { duplicateOf: { id: original.id, stem: original.stem } },
    );
  }

  private async existing(id: string): Promise<QuestionRow> {
    const row = await this.repository.findById(id);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy câu hỏi này.');
    return row;
  }

  private async editable(actor: Actor, id: string): Promise<QuestionRow> {
    const row = await this.existing(id);
    if (!isAuthor(actor, row)) throw this.notAuthor();
    if (row._count.examQuestions > 0) throw this.inUse();
    return row;
  }

  private inUse(): AppError {
    return new AppError(
      409,
      'QUESTION_IN_USE',
      'Câu này đã có trong đề thi nên không sửa được. Hãy thêm một câu mới.',
    );
  }

  private notAuthor(): AppError {
    return new AppError(403, 'FORBIDDEN', 'Chỉ người tạo câu hỏi mới sửa hoặc xóa được.');
  }

  /** For `DeletionService`: what a deleted account wrote goes to the administrator. */
  reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void> {
    return this.repository.reassign(fromId, toId, db);
  }
}
