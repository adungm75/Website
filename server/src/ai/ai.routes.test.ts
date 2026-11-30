import type { AiUsage, DraftDetail, GeneratedDraft } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ScriptedProvider } from '../../test/ai-fixture';
import { createTestContext } from '../../test/context';
import { signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';
import { AiRequestError, AiUnavailableError } from './ai-provider';
import { FallbackProvider } from './fallback-provider';
import { MOCK_QUESTION_SET } from './mock-provider';

const KEY = 'gsk_never_shown_9f8e7d';

const provider = new ScriptedProvider('groq');
const backup = new ScriptedProvider('openrouter');
const ctx = createTestContext(
  {
    AI_PROVIDER: 'groq',
    GROQ_API_KEY: KEY,
    AI_FALLBACK_PROVIDER: 'openrouter',
    OPENROUTER_API_KEY: 'or-key',
    AI_DAILY_LIMIT_PER_TEACHER: '3',
  },
  { aiProvider: new FallbackProvider(provider, backup, { warn: () => undefined }) },
);
const app = createApp(ctx.container);

let teacher: Browser;
let learner: Browser;
let subjectId: string;

beforeEach(async () => {
  await ctx.reset();
  provider.reset();
  backup.reset();
  teacher = await signUpVerified(app, ctx, { email: 'tuan@example.com', name: 'Đào Minh Tuấn' });
  await ctx.prisma.user.update({
    where: { email: 'tuan@example.com' },
    data: { role: 'nguoi_day' },
  });
  learner = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  subjectId = (await ctx.prisma.subject.create({ data: { code: 'CNPM', name: 'CNPM' } })).id;
});
afterAll(() => ctx.close());

const REQUEST = {
  topic: 'kiểm thử phần mềm',
  count: 5,
  kinds: ['mot_dap_an', 'nhieu_dap_an', 'keo_tha_dien', 'keo_tha_sap_xep', 'noi_cap'],
  difficulty: 'trung_binh',
};
const generate = (client: Browser, body: object = {}) =>
  client.post('/api/ai/generate').send({ subjectId, ...REQUEST, ...body });

const counts = async () => ({
  drafts: await ctx.prisma.draft.count(),
  questions: await ctx.prisma.question.count(),
  exams: await ctx.prisma.exam.count(),
});

describe('US-46 · the AI adapter', () => {
  it('turns a valid answer into a draft of the AI, and nothing else', async () => {
    const res = (await generate(teacher).expect(201)).body as GeneratedDraft;
    expect(res.draft).toMatchObject({ source: 'ai', status: 'nhap', original: null, errors: [] });
    expect(res.draft.questions.map((q) => q.draft.type)).toEqual([
      'mot_dap_an',
      'nhieu_dap_an',
      'keo_tha',
      'keo_tha',
      'noi_cap',
    ]);
    expect(res.usage).toEqual({ used: 1, limit: 3, provider: 'groq' });
    expect(await counts()).toEqual({ drafts: 1, questions: 0, exams: 0 });

    const session = await ctx.prisma.aiSession.findUniqueOrThrow({ where: { id: res.sessionId } });
    expect(session.turnCount).toBe(1);
    expect(session.messages).toEqual([
      expect.objectContaining({ role: 'user', kind: 'generate' }),
      expect.objectContaining({ role: 'assistant', draftId: res.draft.id }),
    ]);
  });

  it('asks once more after an answer that breaks the rules, then accepts the fixed one', async () => {
    const wrong = structuredClone(MOCK_QUESTION_SET);
    wrong.questions[0]!.correct = ['x'];
    provider.script = [wrong, MOCK_QUESTION_SET];
    const res = (await generate(teacher).expect(201)).body as GeneratedDraft;
    expect(res.draft.questions).toHaveLength(5);
    expect(provider.sent).toHaveLength(2);
    const retry = provider.sent[1]!.at(-1)!;
    expect(retry.role).toBe('user');
    expect(retry.content).toContain('chưa hợp lệ');
  });

  it('gives up after a second wrong answer and saves nothing', async () => {
    provider.script = [{ questions: 'không phải mảng' }, { nothing: true }];
    const res = await generate(teacher).expect(502);
    expect(res.body.error.code).toBe('AI_INVALID_OUTPUT');
    expect(provider.sent).toHaveLength(2);
    expect(await counts()).toEqual({ drafts: 0, questions: 0, exams: 0 });
  });

  it('says the assistant is busy when the provider is unavailable', async () => {
    provider.script = [new AiUnavailableError('groq', 'HTTP 429')];
    backup.script = [new AiUnavailableError('openrouter', 'timeout')];
    const res = await generate(teacher).expect(503);
    expect(res.body.error.code).toBe('AI_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain(KEY);
  });

  it('refuses a teacher past the daily quota, and lets them in again the next day', async () => {
    for (let turn = 0; turn < 3; turn++) await generate(teacher, { count: 1 }).expect(201);
    const refused = await generate(teacher, { count: 1 }).expect(429);
    expect(refused.body.error).toMatchObject({ code: 'AI_QUOTA' });
    expect(refused.body.error.message).toContain('3 lượt');
    expect((await teacher.get('/api/ai/usage').expect(200)).body as AiUsage).toMatchObject({
      used: 3,
      limit: 3,
    });

    ctx.clock.advance(24 * 3_600_000);
    expect(((await teacher.get('/api/ai/usage').expect(200)).body as AiUsage).used).toBe(0);
    await generate(teacher, { count: 1 }).expect(201);
  });

  it('counts two requests sent at once against the quota one after the other', async () => {
    await generate(teacher, { count: 1 }).expect(201);
    const statuses = (
      await Promise.all([
        generate(teacher, { count: 1 }),
        generate(teacher, { count: 1 }),
        generate(teacher, { count: 1 }),
      ])
    ).map((res) => res.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(2);
    expect(statuses.filter((status) => status === 429)).toHaveLength(1);
  });

  it('sends only what the teacher typed: no name, code or e-mail of anyone', async () => {
    await ctx.prisma.user.update({
      where: { email: 'an@example.com' },
      data: { code: 'SV2310001' },
    });
    await generate(teacher, { material: 'Kiểm thử hộp đen dựa trên đặc tả.' }).expect(201);
    const sent = JSON.stringify(provider.sent);
    for (const secret of [
      'Nguyễn Văn An',
      'an@example.com',
      'SV2310001',
      'Đào Minh Tuấn',
      'tuan@example.com',
      KEY,
    ]) {
      expect(sent).not.toContain(secret);
    }
    expect(sent).toContain('Kiểm thử hộp đen dựa trên đặc tả.');
    const usage = await teacher.get('/api/ai/usage').expect(200);
    expect(JSON.stringify(usage.body)).not.toContain(KEY);
  });

  it('moves to the fallback provider when the main one is unavailable', async () => {
    provider.script = [new AiUnavailableError('groq', 'HTTP 503')];
    const res = (await generate(teacher).expect(201)).body as GeneratedDraft;
    expect(res.draft.questions).toHaveLength(5);
    expect(provider.sent).toHaveLength(1);
    expect(backup.sent).toHaveLength(1);
  });

  it('says a refusal of the provider is a matter of setup, without asking again', async () => {
    provider.script = [new AiRequestError('groq', 'HTTP 401', 'refused')];
    const res = await generate(teacher).expect(503);
    expect(res.body.error.code).toBe('AI_REFUSED');
    expect(provider.sent).toHaveLength(1);
    expect(backup.sent).toHaveLength(0);
  });

  it('refuses an unknown subject before using a turn', async () => {
    await generate(teacher, { subjectId: 'khong-co' }).expect(400);
    expect(provider.sent).toHaveLength(0);
    expect(((await teacher.get('/api/ai/usage').expect(200)).body as AiUsage).used).toBe(0);
  });

  it('is closed to learners', async () => {
    await learner.get('/api/ai/usage').expect(403);
    await generate(learner).expect(403);
    expect(provider.sent).toHaveLength(0);
  });

  it('refuses a request it cannot read, before using a turn', async () => {
    await generate(teacher, { count: 0 }).expect(400);
    await generate(teacher, { kinds: [] }).expect(400);
    expect(((await teacher.get('/api/ai/usage').expect(200)).body as AiUsage).used).toBe(0);
  });

  it('keeps a draft of the AI to its author like any other', async () => {
    const res = (await generate(teacher).expect(201)).body as GeneratedDraft;
    const draft = (await teacher.get(`/api/drafts/${res.draft.id}`).expect(200))
      .body as DraftDetail;
    expect(draft.source).toBe('ai');
  });

  it('gives up cleaning up a text after a second empty answer and keeps the draft as it was', async () => {
    const pasted = (
      await teacher
        .post('/api/imports/text')
        .send({ subjectId, text: 'X?\na/ 1\nb/ 2\nĐáp án đúng là A' })
        .expect(201)
    ).body as DraftDetail;
    provider.script = [{ text: '' }, { nothing: true }];
    const res = await teacher.post('/api/ai/normalize').send({ draftId: pasted.id }).expect(502);
    expect(res.body.error.code).toBe('AI_INVALID_OUTPUT');
    const after = (await teacher.get(`/api/drafts/${pasted.id}`).expect(200)).body as DraftDetail;
    expect(after.original).toBe(pasted.original);
    expect(after.errors).toEqual(pasted.errors);
  });

  it('refuses the cleaned-up text when a card was saved while the AI was writing', async () => {
    const pasted = (
      await teacher
        .post('/api/imports/text')
        .send({ subjectId, text: 'X?\na/ 1\nb/ 2\nĐáp án đúng là A' })
        .expect(201)
    ).body as DraftDetail;
    const edited = pasted.questions.map((question) => ({
      ...question,
      draft: { ...question.draft, stem: 'X đã sửa?' },
    }));
    provider.script = [
      async () => {
        await teacher.patch(`/api/drafts/${pasted.id}`).send({ questions: edited }).expect(200);
        return { text: 'X?\nA. 1\nB. 2\nĐáp án: A' };
      },
    ];
    const res = await teacher.post('/api/ai/normalize').send({ draftId: pasted.id }).expect(409);
    expect(res.body.error.code).toBe('DRAFT_CHANGED');
    const after = (await teacher.get(`/api/drafts/${pasted.id}`).expect(200)).body as DraftDetail;
    expect(after.questions[0]?.draft.stem).toBe('X đã sửa?');
  });

  it('refuses a cleaned-up text that lost questions', async () => {
    const pasted = (
      await teacher
        .post('/api/imports/text')
        .send({ subjectId, text: 'X?\na/ 1\nb/ 2\nĐáp án: A\n\nY?\nA. 1\nB. 2\nĐáp án: B' })
        .expect(201)
    ).body as DraftDetail;
    provider.script = [{ text: 'X?\nA. 1\nB. 2\nĐáp án: A' }];
    const res = await teacher.post('/api/ai/normalize').send({ draftId: pasted.id }).expect(502);
    expect(res.body.error.message).toContain('1/2 câu');
  });
});
