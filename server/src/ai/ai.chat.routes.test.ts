import type { AiSessionDetail, AiSessionSummary, GeneratedDraft } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { parseEvents, ScriptedProvider } from '../../test/ai-fixture';
import { createTestContext } from '../../test/context';
import { signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';
import { AiUnavailableError } from './ai-provider';
import { MOCK_QUESTION_SET } from './mock-provider';

const provider = new ScriptedProvider('groq');
const ctx = createTestContext({ AI_DAILY_LIMIT_PER_TEACHER: '4' }, { aiProvider: provider });
const app = createApp(ctx.container);

let teacher: Browser;
let other: Browser;
let learner: Browser;
let subjectId: string;

async function signUpTeacher(email: string, name: string): Promise<Browser> {
  const client = await signUpVerified(app, ctx, { email, name });
  await ctx.prisma.user.update({ where: { email }, data: { role: 'nguoi_day' } });
  return client;
}

beforeEach(async () => {
  await ctx.reset();
  provider.reset();
  teacher = await signUpTeacher('tuan@example.com', 'Đào Minh Tuấn');
  other = await signUpTeacher('lan@example.com', 'Phạm Thị Lan');
  learner = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  subjectId = (await ctx.prisma.subject.create({ data: { code: 'CNPM', name: 'CNPM' } })).id;
});
afterAll(() => ctx.close());

const newSession = async (client: Browser) =>
  ((await client.post('/api/ai/sessions').expect(201)).body as AiSessionDetail).id;

const ask = (client: Browser, sessionId: string, message: string) =>
  client
    .post(`/api/ai/sessions/${sessionId}/chat`)
    .send({ message })
    .buffer(true)
    .parse((response, done) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => (text += chunk));
      response.on('end', () => done(null, text));
    });

describe('US-47 · conversation with the assistant', () => {
  it('streams the answer piece by piece and keeps both sides in the session', async () => {
    const sessionId = await newSession(teacher);
    provider.script = [['Kiểm thử ', 'hộp đen ', 'dựa trên đặc tả.']];
    const res = await ask(teacher, sessionId, 'Kiểm thử hộp đen là gì?').expect(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(parseEvents(res.body as string)).toEqual([
      { event: 'delta', data: { text: 'Kiểm thử ' } },
      { event: 'delta', data: { text: 'hộp đen ' } },
      { event: 'delta', data: { text: 'dựa trên đặc tả.' } },
      { event: 'done', data: { usage: { used: 1, limit: 4, provider: 'mock' } } },
    ]);

    const session = (await teacher.get(`/api/ai/sessions/${sessionId}`).expect(200))
      .body as AiSessionDetail;
    expect(session.title).toBe('Kiểm thử hộp đen là gì?');
    expect(session.messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Kiểm thử hộp đen là gì?'],
      ['assistant', 'Kiểm thử hộp đen dựa trên đặc tả.'],
    ]);
    const list = (await teacher.get('/api/ai/sessions').expect(200)).body as AiSessionSummary[];
    expect(list.map((item) => item.id)).toEqual([sessionId]);
  });

  it('sends the earlier turns of the conversation with a new message', async () => {
    const sessionId = await newSession(teacher);
    provider.script = [['Một.'], ['Hai.']];
    await ask(teacher, sessionId, 'Câu một?').expect(200);
    await ask(teacher, sessionId, 'Câu hai?').expect(200);
    expect(provider.sent[1]!.map((m) => [m.role, m.content]).slice(1)).toEqual([
      ['user', 'Câu một?'],
      ['assistant', 'Một.'],
      ['user', 'Câu hai?'],
    ]);
  });

  it('answers with an ordinary error before the stream, and an error event during it', async () => {
    const sessionId = await newSession(teacher);
    provider.script = [new AiUnavailableError('groq', 'HTTP 503')];
    const busy = await teacher
      .post(`/api/ai/sessions/${sessionId}/chat`)
      .send({ message: 'Xin chào' })
      .expect(503);
    expect(busy.body.error.code).toBe('AI_UNAVAILABLE');

    provider.script = [['Đang trả lời', new AiUnavailableError('groq', 'stream interrupted')]];
    const cut = await ask(teacher, sessionId, 'Tiếp tục').expect(200);
    const events = parseEvents(cut.body as string);
    expect(events[0]).toEqual({ event: 'delta', data: { text: 'Đang trả lời' } });
    expect(events.at(-1)?.event).toBe('error');
    const session = (await teacher.get(`/api/ai/sessions/${sessionId}`).expect(200))
      .body as AiSessionDetail;
    expect(session.messages.at(-1)).toMatchObject({ role: 'assistant', content: 'Đang trả lời' });
  });

  it('counts each message against the quota', async () => {
    const sessionId = await newSession(teacher);
    for (let turn = 0; turn < 4; turn++) await ask(teacher, sessionId, `Câu ${turn}`).expect(200);
    const refused = await teacher
      .post(`/api/ai/sessions/${sessionId}/chat`)
      .send({ message: 'Thêm một câu' })
      .expect(429);
    expect(refused.body.error.code).toBe('AI_QUOTA');
  });

  it('keeps a conversation to its teacher, and every conversation from learners', async () => {
    const sessionId = await newSession(teacher);
    await other.get(`/api/ai/sessions/${sessionId}`).expect(404);
    await other.post(`/api/ai/sessions/${sessionId}/chat`).send({ message: 'x' }).expect(404);
    expect((await other.get('/api/ai/sessions').expect(200)).body).toEqual([]);
    await learner.get('/api/ai/sessions').expect(403);
    await learner.post('/api/ai/sessions').expect(403);
    expect(provider.sent).toHaveLength(0);
  });
});

describe('US-47 · "Tạo lại câu này"', () => {
  it('writes one question of the draft again, of the same kind, and leaves the others', async () => {
    const first = (
      await teacher
        .post('/api/ai/generate')
        .send({
          subjectId,
          topic: 'Scrum',
          count: 5,
          kinds: ['mot_dap_an', 'nhieu_dap_an', 'keo_tha_dien', 'keo_tha_sap_xep', 'noi_cap'],
        })
        .expect(201)
    ).body as GeneratedDraft;
    const fill = MOCK_QUESTION_SET.questions.find((q) => q.kind === 'keo_tha_dien')!;
    provider.script = [
      { questions: [{ ...fill, stem: 'Trong Scrum, [[1]] và [[2]] là hai vai trò.' }] },
    ];

    const again = (
      await teacher
        .post(`/api/ai/drafts/${first.draft.id}/regenerate`)
        .send({ index: 2, topic: 'Scrum', sessionId: first.sessionId })
        .expect(200)
    ).body as GeneratedDraft;
    expect(again.draft.questions[2]?.draft).toMatchObject({
      type: 'keo_tha',
      mode: 'dien_cho_trong',
      stem: 'Trong Scrum, [[1]] và [[2]] là hai vai trò.',
    });
    expect(again.draft.questions.filter((_, index) => index !== 2)).toEqual(
      first.draft.questions.filter((_, index) => index !== 2),
    );
    expect(again.usage.used).toBe(2);
    const prompt = provider.sent.at(-1)!.at(-1)!.content;
    expect(prompt).toContain('kind = keo_tha_dien');
    expect(prompt).toContain(String(first.draft.questions[2]!.draft.stem));

    await teacher
      .post(`/api/drafts/${first.draft.id}/create-exam`)
      .send({ title: 'Scrum' })
      .expect(201);
    await teacher
      .post(`/api/ai/drafts/${first.draft.id}/regenerate`)
      .send({ index: 0, topic: 'Scrum' })
      .expect(409);
    await other
      .post(`/api/ai/drafts/${first.draft.id}/regenerate`)
      .send({ index: 0, topic: 'Scrum' })
      .expect(403);
  });

  it('keeps the points and chapter the teacher gave, works without the topic, only on AI drafts', async () => {
    const first = (
      await teacher
        .post('/api/ai/generate')
        .send({ subjectId, topic: 'UML', count: 1, kinds: ['mot_dap_an'] })
        .expect(201)
    ).body as GeneratedDraft;
    const edited = first.draft.questions.map((question) => ({
      ...question,
      draft: { ...question.draft, points: 2.5, chapter: 'Chương 4' },
    }));
    await teacher.patch(`/api/drafts/${first.draft.id}`).send({ questions: edited }).expect(200);
    const one = MOCK_QUESTION_SET.questions.find((q) => q.kind === 'mot_dap_an')!;
    provider.script = [{ questions: [{ ...one, stem: 'Biểu đồ nào mô tả các lớp?' }] }];

    const again = (
      await teacher
        .post(`/api/ai/drafts/${first.draft.id}/regenerate`)
        .send({ index: 0 })
        .expect(200)
    ).body as GeneratedDraft;
    expect(again.draft.questions[0]?.draft).toMatchObject({
      stem: 'Biểu đồ nào mô tả các lớp?',
      points: 2.5,
      chapter: 'Chương 4',
    });
    expect(provider.sent.at(-1)!.at(-1)!.content).toContain('cùng nội dung với câu');

    const pasted = await teacher
      .post('/api/imports/text')
      .send({ subjectId, text: 'X?\nA. 1\nB. 2\nĐáp án: A' })
      .expect(201);
    const refused = await teacher
      .post(`/api/ai/drafts/${pasted.body.id as string}/regenerate`)
      .send({ index: 0 })
      .expect(409);
    expect(refused.body.error.code).toBe('NOT_AI_DRAFT');
  });
});
