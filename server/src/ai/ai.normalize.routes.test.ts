import type { DraftDetail, NormalizedDraft } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';
import { normalizeCommonMistakes } from './mock-provider';

// No AI setting: the mock cleans up the text (US-48, criterion 2).
const ctx = createTestContext();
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
  teacher = await signUpTeacher('tuan@example.com', 'Đào Minh Tuấn');
  other = await signUpTeacher('lan@example.com', 'Phạm Thị Lan');
  learner = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  subjectId = (await ctx.prisma.subject.create({ data: { code: 'CNPM', name: 'CNPM' } })).id;
});
afterAll(() => ctx.close());

/** Written the way teachers often do, which the reader does not take. */
const MESSY = [
  'Câu 1. Mô hình nào chia hệ thống thành nhiều bản tăng trưởng?',
  'a/ Mô hình thác nước',
  'b/ Mô hình phát triển tăng dần',
  'Đáp án đúng là B',
  '',
  'Câu 2. Đa hình là gì?',
  '(a) Một lớp có nhiều đối tượng',
  '(b) Một lời gọi, nhiều cách thực hiện',
  'ĐA: B',
].join('\n');

const paste = async (text = MESSY) =>
  (await teacher.post('/api/imports/text').send({ subjectId, text }).expect(201))
    .body as DraftDetail;

describe('US-48 · "Nhờ AI chuẩn hóa"', () => {
  it('rewrites the text in the convention, reads it again, and leaves it a draft', async () => {
    const draft = await paste();
    expect(draft.errors.length).toBeGreaterThan(0);

    const res = (await teacher.post('/api/ai/normalize').send({ draftId: draft.id }).expect(200))
      .body as NormalizedDraft;
    expect(res.draft.errors).toEqual([]);
    expect(res.draft).toMatchObject({ id: draft.id, status: 'nhap', source: 'dan' });
    expect(res.draft.original).toContain('A. Mô hình thác nước');
    expect(res.draft.original).toContain('Đáp án: B');
    expect(res.draft.original).toContain('Câu 2. Đa hình là gì?');
    expect(res.draft.questions.map((q) => (q.draft as { correct: string }).correct)).toEqual([
      'b',
      'b',
    ]);
    expect(res.usage.used).toBe(1);
    expect(await ctx.prisma.question.count()).toBe(0);
    expect(await ctx.prisma.exam.count()).toBe(0);

    const session = await ctx.prisma.aiSession.findFirstOrThrow();
    expect(session.messages).toEqual([
      expect.objectContaining({ role: 'user', kind: 'normalize' }),
      expect.objectContaining({ role: 'assistant', kind: 'normalize', draftId: draft.id }),
    ]);
  });

  it('only cleans up the text of a pasted or Word draft that is still open, of its author', async () => {
    const draft = await paste();
    await other.post('/api/ai/normalize').send({ draftId: draft.id }).expect(403);
    await learner.post('/api/ai/normalize').send({ draftId: draft.id }).expect(403);

    const sheet = await teacher
      .post(`/api/imports/file?subjectId=${subjectId}&name=de.csv`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('loai,noi_dung,lua_chon,dap_an\nmot_dap_an,X?,1 | 2,C\n'))
      .expect(201);
    const refused = await teacher
      .post('/api/ai/normalize')
      .send({ draftId: sheet.body.id as string })
      .expect(409);
    expect(refused.body.error.code).toBe('NOT_TEXT_DRAFT');

    const ai = await teacher
      .post('/api/ai/generate')
      .send({ subjectId, topic: 'UML', count: 1, kinds: ['mot_dap_an'] })
      .expect(201);
    await teacher
      .post('/api/ai/normalize')
      .send({ draftId: ai.body.draft.id as string })
      .expect(409);
  });
});

describe('the mock clean-up', () => {
  it('fixes the usual mistakes and leaves everything else as it was', () => {
    expect(
      normalizeCommonMistakes(
        [
          'Đa hình là gì?',
          'a/ Một',
          '(b) Hai',
          'c - Ba',
          'Đáp án đúng: C',
          'Answer B',
          'ĐA: A',
        ].join('\n'),
      ).split('\n'),
    ).toEqual([
      'Đa hình là gì?',
      'A. Một',
      'B. Hai',
      'C. Ba',
      'Đáp án: C',
      'Đáp án: B',
      'Đáp án: A',
    ]);
  });
});
