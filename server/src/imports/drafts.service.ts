import type {
  CreatedExam,
  DraftDetail,
  DraftSource,
  DraftSummary,
  QuestionDraft,
  QuestionError,
  QuestionValidator,
  ReadQuestion,
  ReadResult,
} from '@app/shared';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import { prismaErrorCode } from '../common/prisma';
import type { ExamsService } from '../exams/exams.service';
import type { Prisma } from '../generated/prisma/client';
import type { QuestionsService } from '../questions/questions.service';
import type { DraftRow, DraftsRepository } from './drafts.repository';
import type { ImportsService } from './imports.service';

type Actor = Pick<SessionUser, 'id' | 'role'>;

/** A JSON text of a value with its keys sorted, so that two equal questions give the same text. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
        )
      : item,
  );
}

/** The original and the cards of a draft, as one text: equal texts, untouched draft. */
const versionOf = (row: { rawData: string | null; content: unknown }) =>
  canonical({ rawData: row.rawData, content: row.content });

/** Open drafts listed on G4 at most. */
const LIST_LIMIT = 20;

const noQuestion = () =>
  new AppError(
    400,
    'VALIDATION_ERROR',
    'Không tìm thấy câu hỏi nào. Hãy xem lại mẫu: mỗi câu có nội dung, các lựa chọn và dòng "Đáp án:".',
  );

/**
 * Drafts (BAN_NHAP, US-45): what was pasted, uploaded or produced by the AI assistant, read
 * and checked, waiting for the teacher. Nothing reaches the bank or an exam until the teacher
 * presses "Tạo đề" on a draft without errors (section 8.11).
 */
export class DraftsService {
  constructor(
    private readonly repository: DraftsRepository,
    private readonly imports: ImportsService,
    private readonly questions: QuestionsService,
    private readonly exams: ExamsService,
    private readonly validator: QuestionValidator,
    private readonly clock: Clock,
  ) {}

  async fromText(actor: Actor, input: { subjectId: string; text: string }): Promise<DraftDetail> {
    // One line of the stored text per line the reader counted.
    const text = input.text.replace(/\r\n?/g, '\n');
    return this.save(actor, input.subjectId, 'dan', text, this.imports.readText(text));
  }

  async fromFile(
    actor: Actor,
    input: { subjectId: string; name: string; file: Buffer },
  ): Promise<DraftDetail> {
    const { source, original, ...result } = await this.imports.readFile(input.name, input.file);
    return this.save(actor, input.subjectId, source, original, result);
  }

  /** Questions written by the AI assistant, already checked: a draft without an original. */
  async fromAi(
    actor: Actor,
    input: { subjectId: string; questions: QuestionDraft[] },
  ): Promise<DraftDetail> {
    return this.save(actor, input.subjectId, 'ai', null, {
      questions: input.questions.map((draft) => ({ draft })),
      errors: [],
    });
  }

  async list(actor: Actor): Promise<DraftSummary[]> {
    const rows = await this.repository.listOpen(actor.id, LIST_LIMIT);
    return rows.map((row) => {
      const errors = row.errors as QuestionError[];
      return {
        id: row.id,
        subject: row.subject,
        source: row.source,
        questionCount: (row.content as ReadQuestion[]).length,
        errorCount: new Set(errors.map((error) => error.question)).size,
        createdAt: row.createdAt.toISOString(),
      };
    });
  }

  async get(actor: Actor, id: string): Promise<DraftDetail> {
    return this.detail(await this.owned(actor, id));
  }

  /**
   * Saves the questions as the teacher left them. A question changed on its card is checked
   * again by the common rules; one left as it was keeps the errors it had, those the reader
   * found included (a point that was not a number, a pair that could not be read…), so that no
   * error disappears without the teacher having looked at its question.
   */
  async update(
    actor: Actor,
    id: string,
    input: { questions: { line?: number; row?: number; draft: Record<string, unknown> }[] },
  ): Promise<DraftDetail> {
    await this.owned(actor, id);
    const questions: ReadQuestion[] = input.questions.map(({ line, row: sheetRow, draft }) => ({
      ...(line !== undefined && { line }),
      ...(sheetRow !== undefined && { row: sheetRow }),
      draft: draft as unknown as ReadQuestion['draft'],
    }));
    const row = await this.repository.transaction(async (db) => {
      await this.repository.lock(id, db);
      const current = (await this.repository.findById(id, db))!;
      this.refuseIfClosed(current);
      const errors = this.carryErrors(
        current.content as ReadQuestion[],
        current.errors as QuestionError[],
        questions,
      );
      await this.repository.update(id, { content: questions, errors }, db);
      return { ...current, content: questions, errors };
    });
    return this.detail(row);
  }

  /** The original of a draft that can be cleaned up: pasted text or a Word file, still open. */
  /**
   * The original of a draft that can be cleaned up: pasted text or a Word file, still open.
   * `version` stands for the whole draft as it is now (text and cards), for `replaceText`.
   */
  async textOf(
    actor: Actor,
    id: string,
  ): Promise<{ text: string; errors: QuestionError[]; version: string }> {
    const row = await this.owned(actor, id);
    this.refuseIfClosed(row);
    if ((row.source !== 'dan' && row.source !== 'word') || row.rawData === null) {
      throw new AppError(
        409,
        'NOT_TEXT_DRAFT',
        'Chỉ chuẩn hóa được bản nháp dán văn bản hoặc nhập từ file Word.',
      );
    }
    return { text: row.rawData, errors: row.errors as QuestionError[], version: versionOf(row) };
  }

  /**
   * The text written again by the AI (US-48): read like a paste and checked anew, it replaces
   * the original and the questions of the draft, which stays a draft. Refused when the draft
   * changed while the AI was writing (a card saved meanwhile included), so that no edit made
   * in the meantime is lost; refused too when the new text lost questions on the way.
   */
  async replaceText(
    actor: Actor,
    id: string,
    input: { expectedVersion: string; text: string },
  ): Promise<DraftDetail> {
    await this.owned(actor, id);
    const text = input.text.replace(/\r\n?/g, '\n');
    const result = this.imports.readText(text);
    const row = await this.repository.transaction(async (db) => {
      await this.repository.lock(id, db);
      const current = (await this.repository.findById(id, db))!;
      this.refuseIfClosed(current);
      const before = this.imports.readText(current.rawData ?? '').questions.length;
      if (result.questions.length === 0 || result.questions.length < before) {
        throw new AppError(
          502,
          'AI_INVALID_OUTPUT',
          `Trợ lý AI trả về văn bản còn ${result.questions.length}/${before} câu, nên không dùng. Hãy thử lại hoặc sửa tay trên các thẻ.`,
        );
      }
      if (versionOf(current) !== input.expectedVersion) {
        throw new AppError(
          409,
          'DRAFT_CHANGED',
          'Bản nháp vừa được sửa ở nơi khác. Hãy tải lại rồi thử lại.',
        );
      }
      await this.repository.update(
        id,
        { rawData: text, content: result.questions, errors: result.errors },
        db,
      );
      return { ...current, rawData: text, content: result.questions, errors: result.errors };
    });
    return this.detail(row);
  }

  /**
   * Puts a question written again by the AI at `index`, under the draft's lock. The list may
   * have changed while the AI was writing (another tab, G4): the rest of it is kept as it is
   * now, and the question is refused if the one at `index` is no longer the one replaced.
   */
  async replaceQuestion(
    actor: Actor,
    id: string,
    input: { index: number; expectedStem: string; draft: QuestionDraft },
  ): Promise<DraftDetail> {
    await this.owned(actor, id);
    const row = await this.repository.transaction(async (db) => {
      await this.repository.lock(id, db);
      const current = (await this.repository.findById(id, db))!;
      this.refuseIfClosed(current);
      const before = current.content as ReadQuestion[];
      if (before[input.index]?.draft.stem !== input.expectedStem) {
        throw new AppError(
          409,
          'DRAFT_CHANGED',
          'Bản nháp vừa được sửa ở nơi khác. Hãy tải lại rồi tạo lại câu này.',
        );
      }
      const questions = before.map((question, index) =>
        index === input.index ? { draft: input.draft } : question,
      );
      const errors = this.carryErrors(before, current.errors as QuestionError[], questions);
      await this.repository.update(id, { content: questions, errors }, db);
      return { ...current, content: questions, errors };
    });
    return this.detail(row);
  }

  /**
   * "Tạo đề": the questions go into the bank and into a new exam, in one transaction, only if
   * the draft has no error left. The draft is then closed.
   */
  async createExam(actor: Actor, id: string, input: { title: string }): Promise<CreatedExam> {
    await this.owned(actor, id);
    return this.repository.transaction(async (db) => {
      await this.repository.lock(id, db);
      const row = (await this.repository.findById(id, db))!;
      this.refuseIfClosed(row);
      const stored = row.content as ReadQuestion[];
      if (stored.length === 0) throw noQuestion();
      const { questions, errors } = this.check(stored);
      // The stored errors hold those of the reader too, which the common rules cannot see.
      if (errors.length > 0 || (row.errors as QuestionError[]).length > 0) {
        throw new AppError(
          409,
          'DRAFT_HAS_ERRORS',
          'Bản nháp còn câu lỗi. Hãy sửa hết lỗi rồi bấm Tạo đề.',
        );
      }
      const ids = await this.questions.createMany(
        actor,
        {
          subjectId: row.subjectId,
          drafts: questions,
          source: row.source === 'ai' ? 'ai' : 'nhap_file',
        },
        db,
      );
      const examId = await this.exams.createWithQuestions(
        actor,
        {
          subjectId: row.subjectId,
          title: input.title,
          items: ids.map((questionId, index) => ({
            questionId,
            points: questions[index]!.points,
          })),
        },
        db,
      );
      await this.repository.update(id, { status: 'da_tao_de', examId }, db);
      return { examId, questionCount: ids.length };
    });
  }

  private async save(
    actor: Actor,
    subjectId: string,
    source: DraftSource,
    original: string | null,
    result: ReadResult,
  ): Promise<DraftDetail> {
    if (result.questions.length === 0) throw noQuestion();
    try {
      const row = await this.repository.create({
        createdById: actor.id,
        subjectId,
        source,
        rawData: original,
        content: result.questions,
        errors: result.errors,
        createdAt: this.clock.now(),
      });
      return this.detail(row);
    } catch (error) {
      if (prismaErrorCode(error) === 'P2003') {
        throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [
          { path: 'subjectId', message: 'Môn học không tồn tại.' },
        ]);
      }
      throw error;
    }
  }

  /**
   * The errors of the new list: a question found unchanged in the old list keeps its old
   * errors, renumbered; any other question is checked by the common rules.
   */
  private carryErrors(
    before: ReadQuestion[],
    beforeErrors: QuestionError[],
    after: ReadQuestion[],
  ): QuestionError[] {
    const unused = new Map<string, number[]>();
    before.forEach((question, index) => {
      const key = canonical(question);
      unused.set(key, [...(unused.get(key) ?? []), index]);
    });
    const errors: QuestionError[] = [];
    after.forEach((question, index) => {
      const old = unused.get(canonical(question))?.shift();
      if (old !== undefined) {
        for (const error of beforeErrors) {
          if (error.question === old + 1) errors.push({ ...error, question: index + 1 });
        }
        return;
      }
      for (const error of this.check([question]).errors) {
        errors.push({ ...error, question: index + 1 });
      }
    });
    return errors;
  }

  /** The common rules (section 7.2), each error on the line or row of its question. */
  private check(questions: ReadQuestion[]): {
    questions: QuestionDraft[];
    errors: QuestionError[];
  } {
    return this.validator.validate(
      questions.map((question) => question.draft),
      questions.map(({ line, row }) => ({
        ...(line !== undefined && { line }),
        ...(row !== undefined && { row }),
      })),
    );
  }

  private async detail(row: DraftRow): Promise<DraftDetail> {
    const questions = row.content as ReadQuestion[];
    const bank = await this.questions.bankStems(row.subjectId);
    const duplicates = this.validator.findDuplicates(
      questions.map((question) => ({
        stem: typeof question.draft.stem === 'string' ? question.draft.stem : '',
      })),
      bank,
    );
    return {
      id: row.id,
      subject: row.subject,
      source: row.source,
      status: row.status,
      original: row.rawData,
      questions,
      errors: row.errors as QuestionError[],
      duplicates,
      examId: row.examId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private refuseIfClosed(row: DraftRow): void {
    if (row.status !== 'nhap') {
      throw new AppError(
        409,
        'DRAFT_CLOSED',
        row.status === 'da_tao_de'
          ? 'Bản nháp này đã được tạo thành đề.'
          : 'Bản nháp này đã bị hủy.',
      );
    }
  }

  private async owned(actor: Actor, id: string): Promise<DraftRow> {
    const row = await this.repository.findById(id);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bản nháp này.');
    if (row.createdById !== actor.id && actor.role !== 'quan_tri') {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền với bản nháp này.');
    }
    return row;
  }

  /** For `DeletionService`: what a deleted account wrote goes to the administrator. */
  reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void> {
    return this.repository.reassign(fromId, toId, db);
  }
}
