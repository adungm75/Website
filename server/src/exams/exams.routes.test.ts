import {
  bankQuestionSchema,
  examDetailSchema,
  examSummarySchema,
  notEnoughQuestionsSchema,
  randomPickResultSchema,
  type Difficulty,
  type QuestionDraft,
} from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { browser, signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);

let tuan: Browser;
let lan: Browser;
let admin: Browser;
let learner: Browser;
let tuanId: string;
let subjectId: string;
let otherSubjectId: string;

async function makeStaff(email: string, name: string, role: 'nguoi_day' | 'quan_tri') {
  const client = await signUpVerified(app, ctx, { email, name });
  await ctx.prisma.user.update({ where: { email }, data: { role } });
  return client;
}

beforeEach(async () => {
  await ctx.reset();
  tuan = await makeStaff('tuan@example.com', 'Đào Minh Tuấn', 'nguoi_day');
  lan = await makeStaff('lan@example.com', 'Lê Thị Lan', 'nguoi_day');
  admin = await makeStaff('quantri@example.com', 'Quản trị', 'quan_tri');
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

async function question(draft: QuestionDraft, subject = subjectId, client = tuan) {
  const res = await client.post('/api/questions').send({ subjectId: subject, draft }).expect(201);
  return bankQuestionSchema.parse(res.body).id;
}

async function createExam(client = tuan, title = 'Kiểm tra giữa kì') {
  const res = await client.post('/api/exams').send({ subjectId, title }).expect(201);
  return examDetailSchema.parse(res.body);
}

const getExam = async (id: string, client = tuan) =>
  examDetailSchema.parse((await client.get(`/api/exams/${id}`).expect(200)).body);

const setItems = (id: string, items: { questionId: string; points?: number }[], client = tuan) =>
  client.patch(`/api/exams/${id}`).send({ items });

/** A session of the exam that opens `openInMinutes` from now (negative: already open). */
async function sessionOf(examId: string, openInMinutes: number, cancelled = false) {
  const now = ctx.clock.now().getTime();
  const year = await ctx.prisma.academicYear.create({
    data: {
      name: `NH ${Math.random()}`,
      startDate: new Date('2026-08-01'),
      endDate: new Date('2027-07-31'),
    },
  });
  const term = await ctx.prisma.term.create({
    data: {
      academicYearId: year.id,
      name: 'Học kì 1',
      startDate: new Date('2026-09-01'),
      endDate: new Date('2027-01-15'),
    },
  });
  const classroom = await ctx.prisma.classroom.create({
    data: {
      termId: term.id,
      subjectId,
      name: 'Nhóm 01',
      teacherId: tuanId,
      joinCode: Math.random().toString(36).slice(2, 10).toUpperCase(),
    },
  });
  const openAt = new Date(now + openInMinutes * 60_000);
  return ctx.prisma.examSession.create({
    data: {
      examId,
      classroomId: classroom.id,
      title: 'Ca 1',
      openAt,
      closeAt: new Date(openAt.getTime() + 60 * 60_000),
      durationMinutes: 45,
      config: {},
      createdById: tuanId,
      ...(cancelled && { cancelledAt: new Date(openAt.getTime() - 60_000) }),
    },
  });
}

describe('US-20 criterion 1 · choosing questions, each with its own points', () => {
  it('creates an empty draft exam', async () => {
    const exam = await createExam();
    expect(exam).toMatchObject({
      subject: { id: subjectId, code: 'CNPM' },
      title: 'Kiểm tra giữa kì',
      status: 'nhap',
      questionCount: 0,
      totalPoints: 0,
      createdBy: { id: tuanId },
      locked: false,
      items: [],
    });
  });

  it('keeps the chosen questions in order with their points, the default when none is given', async () => {
    const q1 = await question(single('Câu một', { points: 2 }));
    const q2 = await question(single('Câu hai', { points: 1.5 }));
    const q3 = await question(single('Câu ba'));
    const exam = await createExam();
    await setItems(exam.id, [
      { questionId: q3, points: 4 },
      { questionId: q1 },
      { questionId: q2, points: 0.25 },
    ]).expect(200);

    const saved = await getExam(exam.id);
    expect(saved.items.map((item) => [item.question.draft.stem, item.points])).toEqual([
      ['Câu ba', 4],
      ['Câu một', 2],
      ['Câu hai', 0.25],
    ]);
    expect(saved).toMatchObject({ questionCount: 3, totalPoints: 6.25 });
    expect(saved.items.every((item) => item.inBank)).toBe(true);

    // Reordering and dropping a question is one more save of the whole list.
    await setItems(exam.id, [
      { questionId: q2, points: 0.25 },
      { questionId: q3, points: 4 },
    ]).expect(200);
    expect((await getExam(exam.id)).items.map((item) => item.question.id)).toEqual([q2, q3]);
  });

  it('marks a question used by an exam as no longer editable in the bank', async () => {
    const q1 = await question(single('Câu một'));
    const exam = await createExam();
    await setItems(exam.id, [{ questionId: q1 }]).expect(200);
    const bank = bankQuestionSchema.parse(
      (await tuan.get(`/api/questions/${q1}`).expect(200)).body,
    );
    expect(bank).toMatchObject({ canEdit: false, examCount: 1 });
    await tuan
      .patch(`/api/questions/${q1}`)
      .send({ draft: single('Đổi') })
      .expect(409);
  });

  it('refuses a question of another subject, a deleted one, an unknown one, or one given twice', async () => {
    const other = await question(single('Môn khác'), otherSubjectId);
    const gone = await question(single('Đã xóa'));
    await tuan.delete(`/api/questions/${gone}`).expect(204);
    const exam = await createExam();

    for (const questionId of [other, gone, 'khong-co']) {
      const res = await setItems(exam.id, [{ questionId }]).expect(400);
      expect(res.body.error.details).toEqual([
        { path: 'items.0.questionId', message: expect.stringContaining('Câu thứ 1') },
      ]);
    }
    const q1 = await question(single('Câu một'));
    const twice = await setItems(exam.id, [{ questionId: q1 }, { questionId: q1 }]).expect(400);
    expect(twice.body.error.details[0]).toMatchObject({ path: 'items.1.questionId' });
  });

  it('keeps a question that left the bank after it was put in the exam', async () => {
    const q1 = await question(single('Câu một'));
    const q2 = await question(single('Câu hai'));
    const exam = await createExam();
    await setItems(exam.id, [{ questionId: q1 }, { questionId: q2 }]).expect(200);
    await tuan.delete(`/api/questions/${q1}`).expect(204);

    const saved = await getExam(exam.id);
    expect(saved.items.map((item) => [item.question.id, item.inBank])).toEqual([
      [q1, false],
      [q2, true],
    ]);
    // Saving the list again (points changed) still accepts it.
    await setItems(exam.id, [{ questionId: q1, points: 3 }, { questionId: q2 }]).expect(200);
  });

  it('refuses points that are not positive with at most two decimals', async () => {
    const q1 = await question(single('Câu một'));
    const exam = await createExam();
    for (const points of [0, -1, 0.001, 1001]) {
      await setItems(exam.id, [{ questionId: q1, points }]).expect(400);
    }
  });

  it('renames an exam and marks it ready only when it has questions', async () => {
    const exam = await createExam();
    await tuan.patch(`/api/exams/${exam.id}`).send({ status: 'san_sang' }).expect(400);
    const q1 = await question(single('Câu một'));
    await setItems(exam.id, [{ questionId: q1 }]).expect(200);
    const res = await tuan
      .patch(`/api/exams/${exam.id}`)
      .send({ title: 'Cuối kì', description: 'Không dùng tài liệu', status: 'san_sang' })
      .expect(200);
    expect(examDetailSchema.parse(res.body)).toMatchObject({
      title: 'Cuối kì',
      description: 'Không dùng tài liệu',
      status: 'san_sang',
    });
  });

  it('lists a teacher’s own exams, newest first; an administrator sees every exam', async () => {
    await createExam(tuan, 'Đề A');
    ctx.clock.advance(60_000);
    await createExam(tuan, 'Đề B');
    await createExam(lan, 'Đề của Lan');
    const titles = async (client: Browser, query = {}) =>
      (await client.get('/api/exams').query(query).expect(200)).body.map(
        (item: unknown) => examSummarySchema.parse(item).title,
      );
    expect(await titles(tuan)).toEqual(['Đề B', 'Đề A']);
    expect((await titles(admin)).sort()).toEqual(['Đề A', 'Đề B', 'Đề của Lan']);
    expect(await titles(tuan, { subjectId: otherSubjectId })).toEqual([]);
  });

  it('refuses an unknown subject', async () => {
    const res = await tuan
      .post('/api/exams')
      .send({ subjectId: 'khong-co', title: 'X' })
      .expect(400);
    expect(res.body.error.details).toEqual([
      { path: 'subjectId', message: 'Môn học không tồn tại.' },
    ]);
  });
});

describe('US-20 criterion 2 · drawing N questions at random', () => {
  async function bank(count: number, chapter: string, difficulty: Difficulty) {
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      ids.push(await question(single(`${chapter} ${difficulty} ${i}`, { chapter, difficulty })));
    }
    return ids;
  }

  it('gives exactly N distinct questions of the chapter and difficulty asked', async () => {
    const easy = await bank(5, 'Chương 1', 'de');
    await bank(3, 'Chương 1', 'kho');
    await bank(3, 'Chương 2', 'de');
    const exam = await createExam();

    const res = await tuan
      .post(`/api/exams/${exam.id}/random-pick`)
      .send({ count: 3, chapter: 'Chương 1', difficulty: 'de' })
      .expect(200);
    const { questions } = randomPickResultSchema.parse(res.body);
    expect(questions).toHaveLength(3);
    expect(new Set(questions.map((item) => item.id)).size).toBe(3);
    for (const item of questions) {
      expect(easy).toContain(item.id);
      expect(item.draft).toMatchObject({ chapter: 'Chương 1', difficulty: 'de' });
    }
  });

  it('never draws a question the exam already holds', async () => {
    const easy = await bank(4, 'Chương 1', 'de');
    const exam = await createExam();
    await setItems(exam.id, [{ questionId: easy[0]! }]).expect(200);
    const res = await tuan
      .post(`/api/exams/${exam.id}/random-pick`)
      .send({ count: 2, chapter: 'Chương 1', exclude: [easy[1]] })
      .expect(200);
    const ids = randomPickResultSchema.parse(res.body).questions.map((item) => item.id);
    expect(ids.sort()).toEqual([easy[2], easy[3]].sort());
  });

  it('says how many are missing when the bank has too few', async () => {
    await bank(2, 'Chương 1', 'kho');
    await question(single('Môn khác', { chapter: 'Chương 1', difficulty: 'kho' }), otherSubjectId);
    const gone = await question(single('Đã xóa', { chapter: 'Chương 1', difficulty: 'kho' }));
    await tuan.delete(`/api/questions/${gone}`).expect(204);
    const exam = await createExam();

    const res = await tuan
      .post(`/api/exams/${exam.id}/random-pick`)
      .send({ count: 5, chapter: 'Chương 1', difficulty: 'kho' })
      .expect(409);
    expect(res.body.error).toMatchObject({
      code: 'NOT_ENOUGH_QUESTIONS',
      message: 'Ngân hàng chỉ có 2 câu khớp điều kiện, còn thiếu 3 câu.',
    });
    expect(notEnoughQuestionsSchema.parse(res.body.error.details)).toEqual({
      wanted: 5,
      available: 2,
      missing: 3,
    });
  });

  it('refuses a count that is not a whole number from 1', async () => {
    const exam = await createExam();
    for (const count of [0, 1.5, -2]) {
      await tuan.post(`/api/exams/${exam.id}/random-pick`).send({ count }).expect(400);
    }
  });
});

describe('US-20 criterion 3 · an exam whose session has started keeps its questions', () => {
  it('refuses to change the questions and suggests duplicating', async () => {
    const q1 = await question(single('Câu một'));
    const q2 = await question(single('Câu hai'));
    const exam = await createExam();
    await setItems(exam.id, [{ questionId: q1 }]).expect(200);
    await sessionOf(exam.id, -5);

    expect((await getExam(exam.id)).locked).toBe(true);
    const res = await setItems(exam.id, [{ questionId: q1 }, { questionId: q2 }]).expect(409);
    expect(res.body.error).toMatchObject({
      code: 'EXAM_LOCKED',
      message: expect.stringContaining('nhân bản'),
    });
    await setItems(exam.id, [{ questionId: q1, points: 5 }]).expect(409);
    await tuan.post(`/api/exams/${exam.id}/random-pick`).send({ count: 1 }).expect(409);
    // The questions are what is locked; the name can still be fixed.
    await tuan.patch(`/api/exams/${exam.id}`).send({ title: 'Tên mới' }).expect(200);
    expect((await getExam(exam.id)).items.map((item) => item.points)).toEqual([1]);
  });

  it('still lets the questions change before the session opens, or if it was cancelled first', async () => {
    const q1 = await question(single('Câu một'));
    const exam = await createExam();
    await sessionOf(exam.id, 30);
    await sessionOf(exam.id, -5, true);
    expect((await getExam(exam.id)).locked).toBe(false);
    await setItems(exam.id, [{ questionId: q1 }]).expect(200);

    ctx.clock.advance(31 * 60_000);
    expect((await getExam(exam.id)).locked).toBe(true);
  });
});

describe('US-20 criterion 4 · duplicating an exam', () => {
  it('makes a new draft with the same questions and points, even from a locked exam', async () => {
    const q1 = await question(single('Câu một'));
    const q2 = await question(single('Câu hai'));
    const exam = await createExam();
    await setItems(exam.id, [
      { questionId: q2, points: 3 },
      { questionId: q1, points: 0.5 },
    ]).expect(200);
    await tuan
      .patch(`/api/exams/${exam.id}`)
      .send({ status: 'san_sang', description: 'Mô tả' })
      .expect(200);
    await sessionOf(exam.id, -5);

    const res = await tuan.post(`/api/exams/${exam.id}/duplicate`).expect(201);
    const copy = examDetailSchema.parse(res.body);
    expect(copy.id).not.toBe(exam.id);
    expect(copy).toMatchObject({
      title: 'Kiểm tra giữa kì (bản sao)',
      description: 'Mô tả',
      status: 'nhap',
      locked: false,
      createdBy: { id: tuanId },
      totalPoints: 3.5,
    });
    expect(copy.items.map((item) => [item.question.id, item.points])).toEqual([
      [q2, 3],
      [q1, 0.5],
    ]);
    // The copy can be changed; the original stays as it was.
    await setItems(copy.id, [{ questionId: q1 }]).expect(200);
    expect((await getExam(exam.id)).items).toHaveLength(2);
  });
});

describe('US-20 · the cases around the criteria', () => {
  it('stays locked when a session is cancelled after it opened', async () => {
    const exam = await createExam();
    const session = await sessionOf(exam.id, -10);
    await ctx.prisma.examSession.update({
      where: { id: session.id },
      data: { cancelledAt: new Date(session.openAt.getTime() + 60_000) },
    });
    expect((await getExam(exam.id)).locked).toBe(true);
  });

  it('lets an administrator change and duplicate another teacher’s exam; the copy is theirs', async () => {
    const q1 = await question(single('Câu một'));
    const exam = await createExam();
    await setItems(exam.id, [{ questionId: q1 }], admin).expect(200);
    const copy = examDetailSchema.parse(
      (await admin.post(`/api/exams/${exam.id}/duplicate`).expect(201)).body,
    );
    const adminId = (
      await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'quantri@example.com' } })
    ).id;
    expect(copy.createdBy.id).toBe(adminId);
    await tuan.get(`/api/exams/${copy.id}`).expect(403);
  });

  it('keeps in a copy a question that has left the bank', async () => {
    const q1 = await question(single('Câu một'));
    const exam = await createExam();
    await setItems(exam.id, [{ questionId: q1 }]).expect(200);
    await tuan.delete(`/api/questions/${q1}`).expect(204);
    const copy = examDetailSchema.parse(
      (await tuan.post(`/api/exams/${exam.id}/duplicate`).expect(201)).body,
    );
    expect(copy.items.map((item) => [item.question.id, item.inBank])).toEqual([[q1, false]]);
  });

  it('refuses to empty an exam that is ready', async () => {
    const q1 = await question(single('Câu một'));
    const exam = await createExam();
    await setItems(exam.id, [{ questionId: q1 }]).expect(200);
    await tuan.patch(`/api/exams/${exam.id}`).send({ status: 'san_sang' }).expect(200);
    await setItems(exam.id, []).expect(400);
    expect((await getExam(exam.id)).items).toHaveLength(1);
  });
});

describe('US-20 · who may do what', () => {
  it('keeps one teacher out of another teacher’s exam, and learners out of every exam', async () => {
    const exam = await createExam();
    await lan.get(`/api/exams/${exam.id}`).expect(403);
    await lan.patch(`/api/exams/${exam.id}`).send({ title: 'Của tôi' }).expect(403);
    await lan.post(`/api/exams/${exam.id}/duplicate`).expect(403);
    await lan.post(`/api/exams/${exam.id}/random-pick`).send({ count: 1 }).expect(403);
    await admin.get(`/api/exams/${exam.id}`).expect(200);

    await learner.get('/api/exams').expect(403);
    await learner.get(`/api/exams/${exam.id}`).expect(403);
    await learner.post('/api/exams').send({ subjectId, title: 'X' }).expect(403);
    await browser(app).get('/api/exams').expect(401);
    await tuan.get('/api/exams/khong-co').expect(404);
  });
});
