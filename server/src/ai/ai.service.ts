import {
  aiQuestionSetSchema,
  normalizedTextSchema,
  dayIn,
  QuestionValidator,
  type AiSessionDetail,
  type AiSessionSummary,
  type AiUsage,
  type GeneratedDraft,
  type NormalizedDraft,
  type GenerateQuestionsInput,
  type QuestionDraft,
  type QuestionDraftInput,
  type SheetKind,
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
import type { AiSessionRow, AiSessionsRepository, StoredMessage } from './ai-sessions.repository';
import {
  CHAT_HISTORY,
  CHAT_PROMPT,
  generatePrompt,
  NORMALIZE_PROMPT,
  normalizePrompt,
  regeneratePrompt,
  retryPrompt,
  SYSTEM_PROMPT,
} from './prompts';

/** Conversations listed on G5 at most. */
const SESSION_LIST_LIMIT = 30;

/** The kind of a question, as the AI is asked for it. */
function sheetKindOf(draft: QuestionDraftInput): SheetKind {
  if (draft.type === 'keo_tha')
    return draft.mode === 'sap_xep' ? 'keo_tha_sap_xep' : 'keo_tha_dien';
  return draft.type;
}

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

/** The schema of a cleaned-up text (US-48). */
const NORMALIZED_TEXT_SCHEMA: JsonSchemaSpec = {
  name: 'normalized_text',
  schema: withoutDialect(z.toJSONSchema(normalizedTextSchema) as Record<string, unknown>),
};

/** Every turn of the day is counted, so the sessions of the last day and a bit are enough. */
const COUNT_WINDOW_MS = 26 * 3_600_000;

export interface AiSettings {
  dailyLimit: number;
  provider: AiUsage['provider'];
}

/** Where the quota and the provider's name come from: Q3 can change them at any time (US-51). */
export interface AiSettingsSource {
  current(): Promise<AiSettings>;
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
    private readonly settings: AiSettingsSource,
  ) {}

  async usage(actor: Actor): Promise<AiUsage> {
    const settings = await this.settings.current();
    return {
      used: await this.usedToday(actor.id),
      limit: settings.dailyLimit,
      provider: settings.provider,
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

  async listSessions(actor: Actor): Promise<AiSessionSummary[]> {
    const rows = await this.sessions.list(actor.id, SESSION_LIST_LIMIT);
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  /** A new, empty conversation; it costs no turn. */
  async createSession(actor: Actor): Promise<AiSessionDetail> {
    const now = this.clock.now();
    const row = await this.sessions.create({
      teacherId: actor.id,
      title: 'Cuộc trò chuyện mới',
      messages: [],
      turnCount: 0,
      at: now,
    });
    return this.sessionDetail(row);
  }

  async getSession(actor: Actor, id: string): Promise<AiSessionDetail> {
    return this.sessionDetail(await this.ownedSession(actor, id));
  }

  /**
   * One message of the conversation (US-47): the turn is counted first, then the answer comes
   * piece by piece. Whatever was written, even if the teacher leaves early, is kept in the
   * session. A provider that cannot answer fails before the first piece, so the route can still
   * answer with an ordinary error.
   */
  async chat(
    actor: Actor,
    sessionId: string,
    message: string,
    signal?: AbortSignal,
  ): Promise<{ pieces: AsyncIterable<string>; usage: () => Promise<AiUsage> }> {
    const session = await this.ownedSession(actor, sessionId);
    await this.reserve(actor, sessionId, message, { kind: 'chat', content: message });
    const history: ChatMessage[] = session.messages
      .slice(-CHAT_HISTORY)
      .map(({ role, content }) => ({ role, content }));
    const messages: ChatMessage[] = [
      { role: 'system', content: CHAT_PROMPT },
      ...history,
      { role: 'user', content: message },
    ];
    // The first message names the conversation.
    if (session.messages.length === 0) await this.sessions.rename(sessionId, message.slice(0, 100));

    return {
      pieces: this.answer(actor, sessionId, messages, signal),
      usage: () => this.usage(actor),
    };
  }

  /** The provider's answer, piece by piece; what was written is recorded however it ends. */
  private async *answer(
    actor: Actor,
    sessionId: string,
    messages: ChatMessage[],
    signal?: AbortSignal,
  ): AsyncIterable<string> {
    let text = '';
    try {
      for await (const piece of this.provider.chat(messages, { signal })) {
        text += piece;
        yield piece;
      }
    } catch (error) {
      if (error instanceof AiUnavailableError) throw this.unavailable(error);
      if (error instanceof AiRequestError) throw this.refused(error);
      throw error;
    } finally {
      await this.record(actor, sessionId, {
        kind: 'chat',
        content: text || '(Trợ lý chưa trả lời.)',
      });
    }
  }

  /** "Tạo lại câu này" (US-47): question `index` of a draft, written again, same kind. */
  async regenerate(
    actor: Actor,
    draftId: string,
    input: { index: number; topic?: string; sessionId?: string },
  ): Promise<GeneratedDraft> {
    const draft = await this.drafts.get(actor, draftId);
    if (draft.source !== 'ai') {
      throw new AppError(
        409,
        'NOT_AI_DRAFT',
        'Chỉ tạo lại được câu của bản nháp do trợ lý AI soạn.',
      );
    }
    if (draft.status !== 'nhap') {
      throw new AppError(409, 'DRAFT_CLOSED', 'Bản nháp này đã được tạo thành đề.');
    }
    const old = draft.questions[input.index];
    if (!old) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy câu này trong bản nháp.');
    const stem = String(old.draft.stem ?? '');
    // Without the topic of the set (an old conversation), the question itself says what it is about.
    const topic = input.topic?.trim() || `cùng nội dung với câu: ${stem.slice(0, 300)}`;
    const request: GenerateQuestionsInput = {
      subjectId: draft.subject.id,
      topic,
      count: 1,
      kinds: [sheetKindOf(old.draft)],
      ...(old.draft.difficulty && { difficulty: old.draft.difficulty }),
    };
    const sessionId = await this.reserve(actor, input.sessionId, topic, {
      kind: 'generate',
      content: `Tạo lại câu ${input.index + 1}: ${topic}`,
    });
    const [fresh] = await this.askForQuestions([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: regeneratePrompt(request, stem) },
    ]);
    // The points and chapter the teacher gave the old question stay with the new one.
    const replacement = {
      ...fresh!,
      points: old.draft.points,
      ...(old.draft.chapter !== undefined && { chapter: old.draft.chapter }),
    } as QuestionDraft;
    const updated = await this.drafts.replaceQuestion(actor, draftId, {
      index: input.index,
      expectedStem: stem,
      draft: replacement,
    });
    await this.record(actor, sessionId, {
      kind: 'generate',
      content: `Đã viết lại câu ${input.index + 1}.`,
      draftId,
    });
    return { sessionId, draft: updated, usage: await this.usage(actor) };
  }

  /**
   * "Nhờ AI chuẩn hóa" (US-48): the original text of a draft, with the errors the reader found,
   * rewritten by the AI in the convention of section 8.11, then read and checked again. The
   * result is still only a draft; the teacher reviews it and presses "Tạo đề" as before.
   */
  async normalize(actor: Actor, draftId: string): Promise<NormalizedDraft> {
    const { text, errors, version } = await this.drafts.textOf(actor, draftId);
    const sessionId = await this.reserve(actor, undefined, 'Chuẩn hóa văn bản đề', {
      kind: 'normalize',
      content: 'Nhờ AI chuẩn hóa văn bản đề.',
    });
    const messages: ChatMessage[] = [
      { role: 'system', content: NORMALIZE_PROMPT },
      {
        role: 'user',
        content: normalizePrompt(
          text,
          errors.map((error) => QuestionValidator.describe(error)),
        ),
      },
    ];
    let cleaned: string | undefined;
    let conversation = messages;
    for (let attempt = 1; attempt <= 2 && cleaned === undefined; attempt++) {
      let raw: unknown;
      try {
        raw = await this.provider.generateJson(conversation, NORMALIZED_TEXT_SCHEMA);
        const parsed = normalizedTextSchema.safeParse(raw);
        if (parsed.success && parsed.data.text.trim() !== '') cleaned = parsed.data.text;
      } catch (error) {
        if (error instanceof AiUnavailableError) throw this.unavailable(error);
        if (!(error instanceof AiRequestError)) throw error;
        if (error.kind === 'refused') throw this.refused(error);
      }
      if (cleaned === undefined) {
        conversation = [
          ...messages,
          { role: 'assistant', content: JSON.stringify(raw ?? null) },
          {
            role: 'user',
            content: retryPrompt([
              'Cần đúng JSON { "text": "..." } với toàn bộ văn bản đã chuẩn hóa, không rỗng.',
            ]),
          },
        ];
      }
    }
    if (cleaned === undefined) {
      throw new AppError(
        502,
        'AI_INVALID_OUTPUT',
        'Trợ lý AI không trả về văn bản đã chuẩn hóa (đã thử lại một lần). Hãy sửa tay trên các thẻ.',
      );
    }
    const draft = await this.drafts.replaceText(actor, draftId, {
      expectedVersion: version,
      text: cleaned,
    });
    const left = new Set(draft.errors.map((error) => error.question)).size;
    await this.record(actor, sessionId, {
      kind: 'normalize',
      content: `Đã chuẩn hóa: ${draft.questions.length} câu, còn ${left} câu lỗi.`,
      draftId,
    });
    return { draft, usage: await this.usage(actor) };
  }

  private async ownedSession(actor: Actor, id: string): Promise<AiSessionRow> {
    const session = await this.sessions.findById(id);
    if (!session || session.teacherId !== actor.id) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy cuộc trò chuyện này.');
    }
    return session;
  }

  private sessionDetail(row: AiSessionRow): AiSessionDetail {
    return {
      id: row.id,
      title: row.title,
      updatedAt: row.updatedAt.toISOString(),
      messages: row.messages.map(({ role, content, at, kind, draftId }) => ({
        role,
        content,
        at,
        kind,
        ...(draftId && { draftId }),
      })),
    };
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
    const { dailyLimit } = await this.settings.current();
    return this.sessions.transaction(async (db) => {
      await this.sessions.lockTeacher(actor.id, db);
      if ((await this.usedToday(actor.id, db)) >= dailyLimit) {
        throw new AppError(
          429,
          'AI_QUOTA',
          `Bạn đã dùng hết ${dailyLimit} lượt trợ lý AI hôm nay. Hạn mức được tính lại từ 0 giờ.`,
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
