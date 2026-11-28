import { bankQuestionListSchema, bankQuestionSchema, type QuestionDraft } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { browser, signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);

let tuan: Browser;
let lan: Browser;
let learner: Browser;
let tuanId: string;
let subjectId: string;
let otherSubjectId: string;

async function makeTeacher(email: string, name: string) {
  const client = await signUpVerified(app, ctx, { email, name });
  await ctx.prisma.user.update({ where: { email }, data: { role: 'nguoi_day' } });
  return client;
}

beforeEach(async () => {
  await ctx.reset();
  tuan = await makeTeacher('tuan@example.com', 'Đào Minh Tuấn');
  lan = await makeTeacher('lan@example.com', 'Lê Thị Lan');
  learner = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  tuanId = (await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'tuan@example.com' } })).id;
  subjectId = (await ctx.prisma.subject.create({ data: { code: 'CNPM', name: 'CNPM' } })).id;
  otherSubjectId = (await ctx.prisma.subject.create({ data: { code: 'CSDL', name: 'CSDL' } })).id;
});
afterAll(() => ctx.close());

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `Lựa chọn ${id}` }));
const single = (stem: string, extra: Partial<QuestionDraft> = {}): QuestionDraft =>
  ({
    type: 'mot_dap_an',
    stem,
    options: opts('a', 'b', 'c'),
    correct: 'b',
    points: 1,
    ...extra,
  }) as QuestionDraft;
const ORDER: QuestionDraft = {
  type: 'keo_tha',
  mode: 'sap_xep',
  stem: 'Sắp xếp các bước.',
  items: opts('i1', 'i2', 'i3'),
  correctOrder: ['i3', 'i1', 'i2'],
  points: 2,
  chapter: 'Chương 2',
  difficulty: 'kho',
};

async function create(client: Browser, draft: QuestionDraft, subject = subjectId) {
  const res = await client.post('/api/questions').send({ subjectId: subject, draft }).expect(201);
  return bankQuestionSchema.parse(res.body);
}

/** The texts of an ordering question in their right order: what it means, whatever its ids. */
const rightOrder = (draft: QuestionDraft) =>
  draft.type === 'keo_tha' && draft.mode === 'sap_xep'
    ? draft.correctOrder.map((id) => draft.items.find((item) => item.id === id)!.text)
    : [];

const list = async (client: Browser, query: Record<string, string> = {}) =>
  bankQuestionListSchema.parse(
    (
      await client
        .get('/api/questions')
        .query({ subjectId, ...query })
        .expect(200)
    ).body,
  );

describe('US-17 · writing questions of the four kinds', () => {
  it('stores a question split into shown part and answer, and gives it back whole', async () => {
    const created = await create(tuan, ORDER);
    expect(created).toMatchObject({
      subjectId,
      source: 'soan_tay',
      createdBy: { id: tuanId, name: 'Đào Minh Tuấn' },
      createdAt: ctx.clock.now().toISOString(),
      canEdit: true,
      examCount: 0,
      draft: { stem: ORDER.stem, points: 2, chapter: 'Chương 2', difficulty: 'kho' },
    });
    expect(rightOrder(created.draft)).toEqual(rightOrder(ORDER));

    const row = await ctx.prisma.question.findUniqueOrThrow({ where: { id: created.id } });
    expect(row).toMatchObject({
      type: 'keo_tha',
      defaultPoints: 2,
      chapter: 'Chương 2',
      difficulty: 'kho',
    });
    expect(JSON.stringify(row.content)).not.toContain('correctOrder');
    // The ids of the cards say nothing about the right order (criterion 5).
    const content = row.content as { items: { id: string }[] };
    // Opaque random ids (a random one may well contain "i1" by chance: no substring check).
    for (const item of content.items) expect(item.id).toMatch(/^k[0-9a-z]{8}$/);
    expect((await tuan.get(`/api/questions/${created.id}`).expect(200)).body).toEqual(created);
  });

  it('refuses a question that breaks the common rules and names the field', async () => {
    const res = await tuan
      .post('/api/questions')
      .send({ subjectId, draft: single('Câu sai', { correct: 'z' }) })
      .expect(400);
    expect(res.body.error.details).toEqual([
      { path: 'draft.correct', message: 'Đáp án đúng "z" không có trong các lựa chọn.' },
    ]);
  });

  it('refuses a subject that does not exist', async () => {
    const res = await tuan
      .post('/api/questions')
      .send({ subjectId: 'khong-co', draft: single('Câu?') })
      .expect(400);
    expect(res.body.error.details).toEqual([
      { path: 'subjectId', message: 'Môn học không tồn tại.' },
    ]);
  });
});

describe('US-17 · filtering the bank of a subject', () => {
  beforeEach(async () => {
    await create(tuan, single('Câu dễ chương 1', { chapter: 'Chương 1', difficulty: 'de' }));
    await create(tuan, single('Câu khó chương 1', { chapter: 'Chương 1', difficulty: 'kho' }));
    await create(lan, ORDER);
    await create(tuan, single('Câu của môn khác'), otherSubjectId);
    await ctx.prisma.question.updateMany({
      where: { stem: 'Câu khó chương 1' },
      data: { source: 'ai' },
    });
  });

  const stems = (result: Awaited<ReturnType<typeof list>>) =>
    result.items.map((item) => item.draft.stem).sort();

  it('lists the subject only, with its chapters for the filter', async () => {
    const result = await list(tuan);
    expect(stems(result)).toEqual(['Câu dễ chương 1', 'Câu khó chương 1', 'Sắp xếp các bước.']);
    expect(result.chapters).toEqual(['Chương 1', 'Chương 2']);
    expect(result.total).toBe(3);
  });

  it('keeps only what matches chapter, difficulty, type, source or text', async () => {
    expect(stems(await list(tuan, { chapter: 'Chương 1' }))).toEqual([
      'Câu dễ chương 1',
      'Câu khó chương 1',
    ]);
    expect(stems(await list(tuan, { difficulty: 'kho' }))).toEqual([
      'Câu khó chương 1',
      'Sắp xếp các bước.',
    ]);
    expect(stems(await list(tuan, { type: 'keo_tha' }))).toEqual(['Sắp xếp các bước.']);
    expect(stems(await list(tuan, { source: 'ai' }))).toEqual(['Câu khó chương 1']);
    expect(stems(await list(tuan, { q: 'dễ' }))).toEqual(['Câu dễ chương 1']);
    // Wildcards in the text are searched for as they are.
    expect(stems(await list(tuan, { q: '%' }))).toEqual([]);
    expect(stems(await list(tuan, { q: '_' }))).toEqual([]);
    // Case and accents do not matter.
    expect(stems(await list(tuan, { q: 'CÂU DE' }))).toEqual(['Câu dễ chương 1']);
    expect(stems(await list(tuan, { chapter: 'Chương 1', difficulty: 'de' }))).toEqual([
      'Câu dễ chương 1',
    ]);
  });

  it('finds a stem by a text that holds a wildcard character', async () => {
    await create(tuan, single('Tăng 50% hiệu năng?'));
    expect(stems(await list(tuan, { q: '50%' }))).toEqual(['Tăng 50% hiệu năng?']);
  });

  it('shares the bank with every teacher, but only the author may change a question', async () => {
    const result = await list(lan);
    const mine = result.items.find((item) => item.draft.stem === 'Sắp xếp các bước.')!;
    const theirs = result.items.find((item) => item.draft.stem === 'Câu dễ chương 1')!;
    expect(mine.canEdit).toBe(true);
    expect(theirs.canEdit).toBe(false);
    await lan
      .patch(`/api/questions/${theirs.id}`)
      .send({ draft: single('Đổi') })
      .expect(403);
    await lan.delete(`/api/questions/${theirs.id}`).expect(403);
  });
});

describe('US-17 · duplicates (criterion 4)', () => {
  it('warns when the subject already has the same stem, and adds it when asked to', async () => {
    const first = await create(tuan, single('Mô hình thác nước có mấy giai đoạn?'));
    const again = single('  MÔ HÌNH thác nước có mấy   giai đoạn? ');

    const warned = await tuan.post('/api/questions').send({ subjectId, draft: again }).expect(409);
    expect(warned.body.error).toMatchObject({
      code: 'DUPLICATE_QUESTION',
      details: { duplicateOf: { id: first.id, stem: 'Mô hình thác nước có mấy giai đoạn?' } },
    });
    expect(await ctx.prisma.question.count()).toBe(1);

    await tuan.post('/api/questions').send({ subjectId, draft: again, force: true }).expect(201);
    expect(await ctx.prisma.question.count()).toBe(2);
  });

  it('does not count another subject or a deleted question as a duplicate', async () => {
    await create(tuan, single('Trùng?'), otherSubjectId);
    const deleted = await create(tuan, single('Đã xóa?'));
    await tuan.delete(`/api/questions/${deleted.id}`).expect(204);
    await create(tuan, single('Trùng?'));
    await create(tuan, single('Đã xóa?'));
  });

  it('does not warn a question about itself when it is edited', async () => {
    const question = await create(tuan, single('Câu gốc?'));
    await tuan
      .patch(`/api/questions/${question.id}`)
      .send({ draft: single('Câu gốc?', { correct: 'c' }) })
      .expect(200);
  });
});

describe('US-17 · editing and deleting', () => {
  it('replaces the question when its author edits it', async () => {
    const question = await create(tuan, single('Câu cũ?'));
    const res = await tuan
      .patch(`/api/questions/${question.id}`)
      .send({ draft: ORDER })
      .expect(200);
    const draft = bankQuestionSchema.parse(res.body).draft;
    expect(draft).toMatchObject({ type: 'keo_tha', mode: 'sap_xep', stem: ORDER.stem });
    expect(rightOrder(draft)).toEqual(rightOrder(ORDER));
  });

  it('keeps a question that an exam uses as it is', async () => {
    const question = await create(tuan, single('Câu trong đề?'));
    const exam = await ctx.prisma.exam.create({
      data: { subjectId, title: 'Đề 1', createdById: tuanId },
    });
    await ctx.prisma.examQuestion.create({
      data: { examId: exam.id, questionId: question.id, position: 1, points: 1 },
    });

    expect((await tuan.get(`/api/questions/${question.id}`).expect(200)).body).toMatchObject({
      examCount: 1,
      canEdit: false,
    });
    const res = await tuan
      .patch(`/api/questions/${question.id}`)
      .send({ draft: single('Đổi?') })
      .expect(409);
    expect(res.body.error.message).toBe(
      'Câu này đã có trong đề thi nên không sửa được. Hãy thêm một câu mới.',
    );
  });

  it('deletes softly: gone from the bank, still there for exams, written to the audit log', async () => {
    const question = await create(tuan, single('Câu sẽ xóa?'));
    await tuan.delete(`/api/questions/${question.id}`).expect(204);

    expect((await list(tuan)).items).toEqual([]);
    await tuan.get(`/api/questions/${question.id}`).expect(404);
    const row = await ctx.prisma.question.findUniqueOrThrow({ where: { id: question.id } });
    expect(row.deletedAt).toEqual(ctx.clock.now());
    expect(await ctx.prisma.auditLog.findMany()).toEqual([
      expect.objectContaining({
        actorId: tuanId,
        action: 'question.delete',
        entity: 'question',
        entityId: question.id,
        details: { stem: 'Câu sẽ xóa?' },
      }),
    ]);
    await tuan.delete(`/api/questions/${question.id}`).expect(404);
  });
});

describe('US-17 · learners never reach the bank (criterion 5)', () => {
  it('answers 403 to learners and 401 to visitors on every question endpoint', async () => {
    const question = await create(tuan, single('Câu?'));
    await learner.get('/api/questions').query({ subjectId }).expect(403);
    await learner.get(`/api/questions/${question.id}`).expect(403);
    await learner
      .patch(`/api/questions/${question.id}`)
      .send({ draft: single('X?') })
      .expect(403);
    await learner.delete(`/api/questions/${question.id}`).expect(403);
    await learner
      .post('/api/questions')
      .send({ subjectId, draft: single('X?') })
      .expect(403);
    await browser(app).get(`/api/questions/${question.id}`).expect(401);
  });
});
