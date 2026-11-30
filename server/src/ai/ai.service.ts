import {
  aiQuestionSetSchema,
  dayIn,
  QuestionValidator,
  type AiUsage,
  type GeneratedDraft,
  type GenerateQuestionsInput,
  type QuestionDraft,
} from '@app/shared';
import { z } from 'zod';
import type { AcademicService } from '../academic/academic.service';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import type { Logger } from '../common/logger';
import type { DraftsService } from '../imports/drafts.service';
import {
  AiRequestError,
  AiUnavailableError,
  type AiProvider,
  type ChatMessage,
  type JsonSchemaSpec,
} from './ai-provider';
import type { AiQuestionMapper } from './ai-question-mapper';
import type { AiSessionsRepository, StoredMessage } from './ai-sessions.repository';
import { generatePrompt, retryPrompt, SYSTEM_PROMPT } from './prompts';

type Actor = Pick<SessionUser, 'id' | 'role'>;

/** The schema of a question set, as the providers receive it. */
const QUESTION_SET_SCHEMA: JsonSchemaSpec = {
  name: 'question_set',
  schema: withoutDialect(z.toJSONSchema(aiQuestionSetSchema) as Record<string, unknown>),
};

/** The providers take the schema itself, without the `$schema` line naming its dialect. */
function withoutDialect(schema: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...schema };
  delete copy.$schema;
  return copy;
}

/** Every turn of the day is counted, so the sessions of the last day and a bit are enough. */
const COUNT_WINDOW_MS = 26 * 3_600_000;

export interface AiSettings {
  dailyLimit: number;
  provider: AiUsage['provider'];
}

/**
 * The teacher's AI assistant (section 8.12): the daily quota, the requests to the provider and
 * the check of what comes back. The AI never writes to the bank: a valid answer becomes a draft
 * (BAN_NHAP), and only the teacher's "Tạo đề" makes questions and an exam of it.
 */
export class AiService {
  constructor(
    private readonly provider: AiProvider,
    private readonly sessions: AiSessionsRepository,
    private readonly drafts: DraftsService,
    private readonly academic: AcademicService,
    private readonly validator: QuestionValidator,
    private readonly mapper: AiQuestionMapper,
    private readonly clock: Clock,
    private readonly logger: Pick<Logger, 'warn'>,
    private readonly settings: AiSettings,
  ) {}

  async usage(actor: Actor): Promise<AiUsage> {
    return {
      used: await this.usedToday(actor.id),
      limit: this.settings.dailyLimit,
      provider: this.settings.provider,
    };
  }

  /** A set of questions on a topic, checked, saved as a draft of the AI (US-46, US-47). */
  async generate(actor: Actor, input: GenerateQuestionsInput): Promise<GeneratedDraft> {
    // A wrong subject is said before a turn is spent on it.
    await this.academic.assertSubjectExists(input.subjectId);
    const sessionId = await this.reserve(actor, input.sessionId, input.topic, {
      kind: 'generate',
      content: `Soạn ${input.count} câu: ${input.topic}`,
    });
    const questions = await this.askForQuestions([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: generatePrompt(input) },
    ]);
    const draft = await this.drafts.fromAi(actor, { subjectId: input.subjectId, questions });
    await this.record(actor, sessionId, {
      kind: 'generate',
      content: `Đã soạn ${questions.length} câu vào bản nháp.`,
      draftId: draft.id,
    });
    return { sessionId, draft, usage: await this.usage(actor) };
  }

  /**
   * Asks for a question set and checks it with the common rules (section 7.2). An answer that
   * breaks the schema or a rule is asked for once more, with what was wrong; then refused.
   */
  private async askForQuestions(messages: ChatMessage[]): Promise<QuestionDraft[]> {
    let conversation = messages;
    for (let attempt = 1; attempt <= 2; attempt++) {
      let raw: unknown;
      let problems: string[];
      try {
        raw = await this.provider.generateJson(conversation, QUESTION_SET_SCHEMA);
        const parsed = aiQuestionSetSchema.safeParse(raw);
        if (!parsed.success) {
          problems = parsed.error.issues.map(
            (issue) => `${issue.path.join('.')}: ${issue.message}`,
          );
        } else if (parsed.data.questions.length === 0) {
          problems = ['Không có câu hỏi nào.'];
        } else {
          const result = this.validator.validate(
            parsed.data.questions.map((question) => this.mapper.toDraft(question)),
          );
          if (result.errors.length === 0) return result.questions;
          problems = result.errors.map((error) => QuestionValidator.describe(error));
        }
      } catch (error) {
        if (error instanceof AiUnavailableError) throw this.unavailable(error);
        if (!(error instanceof AiRequestError)) throw error;
        if (error.kind === 'refused') throw this.refused(error);
        problems = ['Câu trả lời không phải JSON đúng schema.'];
      }
      this.logger.warn(
        { provider: this.provider.name, attempt, problems: problems.length },
        'AI answer refused by the checks',
      );
      conversation = [
        ...messages,
        { role: 'assistant', content: JSON.stringify(raw ?? null) },
        { role: 'user', content: retryPrompt(problems) },
      ];
    }
    throw new AppError(
      502,
      'AI_INVALID_OUTPUT',
      'Trợ lý AI trả về bộ đề không hợp lệ (đã thử lại một lần). Hãy thử lại hoặc diễn đạt yêu cầu khác.',
    );
  }

  /** A wrong key, a model the account may not use…: asking again would not help. */
  private refused(error: AiRequestError): AppError {
    this.logger.warn({ provider: error.provider, reason: error.reason }, 'AI provider refused');
    return new AppError(
      503,
      'AI_REFUSED',
      'Nhà cung cấp AI từ chối yêu cầu, có thể do cấu hình. Hãy báo quản trị viên kiểm tra khóa và mô hình AI.',
    );
  }

  private unavailable(error: AiUnavailableError): AppError {
    this.logger.warn({ provider: error.provider, reason: error.reason }, 'AI unavailable');
    return new AppError(
      503,
      'AI_UNAVAILABLE',
      'Trợ lý AI đang bận hoặc không kết nối được. Hãy thử lại sau ít phút.',
    );
  }

  /**
   * Counts the turn against the daily quota and writes it into its session (a new one without
   * `sessionId`), under a lock on the teacher so two requests at once cannot both pass.
   * @returns the id of the session.
   */
  private async reserve(
    actor: Actor,
    sessionId: string | undefined,
    title: string,
    turn: Pick<StoredMessage, 'kind' | 'content'>,
  ): Promise<string> {
    const message: StoredMessage = { role: 'user', at: this.clock.now().toISOString(), ...turn };
    return this.sessions.transaction(async (db) => {
      await this.sessions.lockTeacher(actor.id, db);
      if ((await this.usedToday(actor.id, db)) >= this.settings.dailyLimit) {
        throw new AppError(
          429,
          'AI_QUOTA',
          `Bạn đã dùng hết ${this.settings.dailyLimit} lượt trợ lý AI hôm nay. Hạn mức được tính lại từ 0 giờ.`,
        );
      }
      if (sessionId === undefined) {
        const created = await this.sessions.create(
          {
            teacherId: actor.id,
            title: title.slice(0, 100),
            messages: [message],
            turnCount: 1,
            at: this.clock.now(),
          },
          db,
        );
        return created.id;
      }
      const session = await this.sessions.findById(sessionId, db);
      if (!session || session.teacherId !== actor.id) {
        throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy cuộc trò chuyện này.');
      }
      await this.sessions.update(
        sessionId,
        {
          messages: [...session.messages, message],
          turnCount: session.turnCount + 1,
          at: this.clock.now(),
        },
        db,
      );
      return sessionId;
    });
  }

  /** Adds the assistant's side of a turn to its session. */
  private async record(
    actor: Actor,
    sessionId: string,
    turn: Pick<StoredMessage, 'kind' | 'content' | 'draftId'>,
  ): Promise<void> {
    const message: StoredMessage = {
      role: 'assistant',
      at: this.clock.now().toISOString(),
      ...turn,
    };
    await this.sessions.transaction(async (db) => {
      await this.sessions.lockTeacher(actor.id, db);
      const session = await this.sessions.findById(sessionId, db);
      if (!session) return;
      await this.sessions.update(
        sessionId,
        {
          messages: [...session.messages, message],
          turnCount: session.turnCount,
          at: this.clock.now(),
        },
        db,
      );
    });
  }

  /** User turns of the teacher on the school's calendar day. */
  private async usedToday(
    teacherId: string,
    db?: Parameters<AiSessionsRepository['listSince']>[2],
  ): Promise<number> {
    const now = this.clock.now();
    const { timezone } = await this.academic.getSchoolSettings();
    const today = dayIn(timezone, now);
    const sessions = await this.sessions.listSince(
      teacherId,
      new Date(now.getTime() - COUNT_WINDOW_MS),
      db,
    );
    return sessions
      .flatMap((session) => session.messages)
      .filter(
        (message) => message.role === 'user' && dayIn(timezone, new Date(message.at)) === today,
      ).length;
  }
}
