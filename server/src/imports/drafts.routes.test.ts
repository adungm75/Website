import type { CreatedExam, DraftDetail, DraftSummary } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';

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

const TEXT = [
  'Câu 1. Mô hình nào chia hệ thống thành nhiều bản tăng trưởng?',
  'A. Mô hình thác nước',
  'B. Mô hình phát triển tăng dần',
  'Đáp án: B',
  'Điểm: 2',
  '',
  'Câu 2. Hoạt động nào thuộc kỹ nghệ yêu cầu?',
  'A) Phỏng vấn người dùng',
  'B) Viết kiểm thử đơn vị',
  'C) Thẩm định yêu cầu',
  'ANSWER: A, E',
].join('\n');

const paste = (client: Browser, text = TEXT) =>
  client.post('/api/imports/text').send({ subjectId, text });

const counts = async () => ({
  questions: await ctx.prisma.question.count(),
  exams: await ctx.prisma.exam.count(),
});

describe('US-45 · drafts and "Tạo đề"', () => {
  it('saves what was pasted as a draft, with its errors by line, and creates nothing else', async () => {
    const draft = (await paste(teacher).expect(201)).body as DraftDetail;
    expect(draft).toMatchObject({
      source: 'dan',
      status: 'nhap',
      original: TEXT,
      examId: null,
      subject: { id: subjectId, code: 'CNPM' },
    });
    expect(draft.questions.map((q) => q.line)).toEqual([1, 7]);
    expect(draft.errors).toEqual([
      expect.objectContaining({ question: 2, line: 11, field: 'correct' }),
    ]);
    expect(await ctx.prisma.draft.count()).toBe(1);
    expect(await counts()).toEqual({ questions: 0, exams: 0 });

    const again = (await teacher.get(`/api/drafts/${draft.id}`).expect(200)).body as DraftDetail;
    expect(again).toEqual(draft);
    const list = (await teacher.get('/api/drafts').expect(200)).body as DraftSummary[];
    expect(list).toEqual([
      expect.objectContaining({ id: draft.id, questionCount: 2, errorCount: 1, source: 'dan' }),
    ]);
  });

  it('refuses "Tạo đề" while an error is left, then creates the questions and the exam', async () => {
    const draft = (await paste(teacher).expect(201)).body as DraftDetail;
    const refused = await teacher
      .post(`/api/drafts/${draft.id}/create-exam`)
      .send({ title: 'Kiểm tra chương 1' })
      .expect(409);
    expect(refused.body.error.code).toBe('DRAFT_HAS_ERRORS');
    expect(await counts()).toEqual({ questions: 0, exams: 0 });

    // The teacher fixes question 2 on its card.
    const questions = draft.questions.map((question, index) =>
      index === 1
        ? { ...question, draft: { ...question.draft, type: 'nhieu_dap_an', correct: ['a', 'c'] } }
        : question,
    );
    const fixed = (await teacher.patch(`/api/drafts/${draft.id}`).send({ questions }).expect(200))
      .body as DraftDetail;
    expect(fixed.errors).toEqual([]);
    expect(fixed.questions[1]?.line).toBe(7);

    const created = (
      await teacher
        .post(`/api/drafts/${draft.id}/create-exam`)
        .send({ title: 'Kiểm tra chương 1' })
        .expect(201)
    ).body as CreatedExam;
    expect(created.questionCount).toBe(2);

    const exam = await ctx.prisma.exam.findUniqueOrThrow({
      where: { id: created.examId },
      include: { questions: { orderBy: { position: 'asc' }, include: { question: true } } },
    });
    expect(exam.title).toBe('Kiểm tra chương 1');
    expect(exam.status).toBe('san_sang');
    expect(exam.subjectId).toBe(subjectId);
    expect(exam.questions.map((item) => [item.question.stem, item.points])).toEqual([
      ['Mô hình nào chia hệ thống thành nhiều bản tăng trưởng?', 2],
      ['Hoạt động nào thuộc kỹ nghệ yêu cầu?', 1],
    ]);
    expect(exam.questions.map((item) => item.question.source)).toEqual(['nhap_file', 'nhap_file']);
    expect(exam.questions.map((item) => item.question.type)).toEqual([
      'mot_dap_an',
      'nhieu_dap_an',
    ]);

    const closed = (await teacher.get(`/api/drafts/${draft.id}`).expect(200)).body as DraftDetail;
    expect(closed).toMatchObject({ status: 'da_tao_de', examId: created.examId });
    expect((await teacher.get('/api/drafts').expect(200)).body).toEqual([]);

    // Pressed twice, or edited afterwards: nothing more is created.
    const twice = await teacher
      .post(`/api/drafts/${draft.id}/create-exam`)
      .send({ title: 'Lần nữa' })
      .expect(409);
    expect(twice.body.error.code).toBe('DRAFT_CLOSED');
    await teacher.patch(`/api/drafts/${draft.id}`).send({ questions }).expect(409);
    expect(await counts()).toEqual({ questions: 2, exams: 1 });
  });

  it('checks edited cards with the common rules', async () => {
    const draft = (await paste(teacher).expect(201)).body as DraftDetail;
    const questions = draft.questions.map((question) => ({
      ...question,
      draft: { ...question.draft, stem: '' },
    }));
    const body = (await teacher.patch(`/api/drafts/${draft.id}`).send({ questions }).expect(200))
      .body as DraftDetail;
    expect(body.errors.filter((e) => e.field === 'stem').map((e) => [e.question, e.line])).toEqual([
      [1, 1],
      [2, 7],
    ]);
  });

  it('warns about a question already in the bank of the subject', async () => {
    await teacher
      .post('/api/questions')
      .send({
        subjectId,
        draft: {
          type: 'mot_dap_an',
          stem: 'Mô hình nào chia hệ thống thành   nhiều bản tăng trưởng?',
          options: [
            { id: 'a', text: '1' },
            { id: 'b', text: '2' },
          ],
          correct: 'a',
          points: 1,
        },
      })
      .expect(201);
    const draft = (await paste(teacher).expect(201)).body as DraftDetail;
    expect(draft.duplicates).toEqual([
      { question: 1, duplicateOf: { bankQuestionId: expect.any(String) } },
    ]);
  });

  it('refuses an empty text, an unknown subject or a text without any question', async () => {
    await paste(teacher, '   ').expect(400);
    await teacher.post('/api/imports/text').send({ subjectId: 'khong-co', text: TEXT }).expect(400);
    const none = await teacher
      .post('/api/imports/file?subjectId=' + subjectId + '&name=de.csv')
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('loai,noi_dung,lua_chon\n'))
      .expect(400);
    expect(none.body.error.message).toContain('Không tìm thấy câu hỏi');
    expect(await ctx.prisma.draft.count()).toBe(0);
  });

  it('keeps a draft to its author', async () => {
    const draft = (await paste(teacher).expect(201)).body as DraftDetail;
    await other.get(`/api/drafts/${draft.id}`).expect(403);
    await other.patch(`/api/drafts/${draft.id}`).send({ questions: [] }).expect(403);
    await other.post(`/api/drafts/${draft.id}/create-exam`).send({ title: 'X' }).expect(403);
    expect((await other.get('/api/drafts').expect(200)).body).toEqual([]);
    await learner.get(`/api/drafts/${draft.id}`).expect(403);
    await paste(learner).expect(403);
    await teacher.get('/api/drafts/khong-co').expect(404);
  });

  it('keeps an error of the reader until its question is fixed, even after another edit', async () => {
    const text = TEXT.replace('Điểm: 2', 'Điểm: hai');
    const draft = (await paste(teacher, text).expect(201)).body as DraftDetail;
    expect(draft.errors.map((e) => [e.question, e.field])).toEqual([
      [1, 'points'],
      [2, 'correct'],
    ]);

    // Question 2 is fixed; question 1 is left as read, its point still not a number.
    const fixSecond = draft.questions.map((question, index) =>
      index === 1
        ? { ...question, draft: { ...question.draft, type: 'nhieu_dap_an', correct: ['a', 'c'] } }
        : question,
    );
    const after = (
      await teacher.patch(`/api/drafts/${draft.id}`).send({ questions: fixSecond }).expect(200)
    ).body as DraftDetail;
    expect(after.errors.map((e) => [e.question, e.line, e.field])).toEqual([[1, 5, 'points']]);
    const refused = await teacher
      .post(`/api/drafts/${draft.id}/create-exam`)
      .send({ title: 'Đề' })
      .expect(409);
    expect(refused.body.error.code).toBe('DRAFT_HAS_ERRORS');

    // Deleting question 1 takes its error away; question 2 is then numbered 1.
    const onlySecond = after.questions.slice(1);
    const last = (
      await teacher.patch(`/api/drafts/${draft.id}`).send({ questions: onlySecond }).expect(200)
    ).body as DraftDetail;
    expect(last.errors).toEqual([]);
    await teacher.post(`/api/drafts/${draft.id}/create-exam`).send({ title: 'Đề' }).expect(201);
    expect(await counts()).toEqual({ questions: 1, exams: 1 });
  });

  it('creates one exam when "Tạo đề" is pressed twice at the same time', async () => {
    const text = TEXT.replace('ANSWER: A, E', 'ANSWER: A, C');
    const draft = (await paste(teacher, text).expect(201)).body as DraftDetail;
    const press = () => teacher.post(`/api/drafts/${draft.id}/create-exam`).send({ title: 'Đề' });
    const statuses = (await Promise.all([press(), press()])).map((res) => res.status).sort();
    expect(statuses).toEqual([201, 409]);
    expect(await counts()).toEqual({ questions: 2, exams: 1 });
  });
});
