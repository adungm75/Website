import {
  bankQuestionSchema,
  examDetailSchema,
  sessionSchema,
  startResultSchema,
  type CreateSessionsInput,
  type QuestionDraft,
} from '@app/shared';
import type { Express } from 'express';
import type { TestContext } from './context';
import { agreeToProctoring, signUpVerified, type Browser } from './http';

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `Lựa chọn ${id}` }));

/** One question of each kind, with its points in the exam. */
export const FIXTURE_DRAFTS: { draft: QuestionDraft; points: number }[] = [
  {
    draft: {
      type: 'mot_dap_an',
      stem: 'Một đáp án',
      options: opts('a', 'b', 'c'),
      correct: 'b',
      points: 1,
    },
    points: 1,
  },
  {
    draft: {
      type: 'nhieu_dap_an',
      stem: 'Nhiều đáp án',
      options: opts('a', 'b', 'c', 'd'),
      correct: ['a', 'c'],
      partialCredit: true,
      points: 2,
    },
    points: 2,
  },
  {
    draft: {
      type: 'keo_tha',
      mode: 'sap_xep',
      stem: 'Sắp xếp',
      items: opts('i1', 'i2', 'i3', 'i4'),
      correctOrder: ['i1', 'i2', 'i3', 'i4'],
      points: 2,
    },
    points: 2,
  },
  {
    draft: {
      type: 'noi_cap',
      stem: 'Nối cặp',
      left: opts('l1', 'l2'),
      right: opts('r1', 'r2', 'r3'),
      correct: { l1: 'r1', l2: 'r2' },
      points: 1,
    },
    points: 1.5,
  },
];

export interface ExamFixture {
  teacher: Browser;
  learner: Browser;
  other: Browser;
  learnerId: string;
  classId: string;
  examId: string;
  /** In the order of FIXTURE_DRAFTS. */
  questionIds: string[];
  /** The ids the scrambler gave to the items of the ordering and matching questions. */
  stored: Map<string, { content: unknown; answerKey: unknown }>;
}

/**
 * A teacher, a learner in the teacher's class, another learner outside it, and a ready exam
 * with one question of each kind; for the tests of attempts, submissions and results.
 */
export async function examFixture(app: Express, ctx: TestContext): Promise<ExamFixture> {
  const teacher = await signUpVerified(app, ctx, {
    email: 'tuan@example.com',
    name: 'Đào Minh Tuấn',
  });
  await ctx.prisma.user.update({
    where: { email: 'tuan@example.com' },
    data: { role: 'nguoi_day' },
  });
  const learner = await signUpVerified(app, ctx, {
    email: 'an@example.com',
    name: 'Nguyễn Văn An',
  });
  const other = await signUpVerified(app, ctx, {
    email: 'binh@example.com',
    name: 'Trần Thị Bình',
  });
  const learnerId = (
    await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'an@example.com' } })
  ).id;
  // Both learners agreed to proctoring (US-40), as any learner has before a proctored exam.
  for (const client of [learner, other]) await agreeToProctoring(client);
  const year = await ctx.prisma.academicYear.create({
    data: {
      name: '2026–2027',
      startDate: new Date('2026-08-01T00:00:00Z'),
      endDate: new Date('2027-07-31T00:00:00Z'),
    },
  });
  const termId = (
    await ctx.prisma.term.create({
      data: {
        academicYearId: year.id,
        name: 'Học kì 1',
        startDate: new Date('2026-08-01T00:00:00Z'),
        endDate: new Date('2027-01-17T00:00:00Z'),
      },
    })
  ).id;
  const subjectId = (await ctx.prisma.subject.create({ data: { code: 'CNPM', name: 'CNPM' } })).id;
  const classroom = (
    await teacher.post('/api/classes').send({ termId, subjectId, name: 'Nhóm 01' }).expect(201)
  ).body as { id: string; joinCode: string };
  await learner.post('/api/classes/join').send({ code: classroom.joinCode }).expect(200);

  const questionIds: string[] = [];
  for (const { draft } of FIXTURE_DRAFTS) {
    const res = await teacher.post('/api/questions').send({ subjectId, draft }).expect(201);
    questionIds.push(bankQuestionSchema.parse(res.body).id);
  }
  const examId = examDetailSchema.parse(
    (await teacher.post('/api/exams').send({ subjectId, title: 'Giữa kì' }).expect(201)).body,
  ).id;
  await teacher
    .patch(`/api/exams/${examId}`)
    .send({
      items: questionIds.map((questionId, index) => ({
        questionId,
        points: FIXTURE_DRAFTS[index]!.points,
      })),
      status: 'san_sang',
    })
    .expect(200);
  const rows = await ctx.prisma.question.findMany({ where: { id: { in: questionIds } } });
  const stored = new Map(
    rows.map((row) => [row.id, { content: row.content, answerKey: row.answerKey }]),
  );
  return { teacher, learner, other, learnerId, classId: classroom.id, examId, questionIds, stored };
}

/** A session of the fixture's exam, open now unless told otherwise. */
export async function openSession(
  ctx: TestContext,
  fixture: ExamFixture,
  extra: Partial<CreateSessionsInput> = {},
) {
  const at = (minutes: number) =>
    new Date(ctx.clock.now().getTime() + minutes * 60_000).toISOString();
  const res = await fixture.teacher
    .post('/api/sessions')
    .send({
      examId: fixture.examId,
      classroomIds: [fixture.classId],
      assignAt: null,
      openAt: at(-5),
      closeAt: at(60),
      durationMinutes: 45,
      ...extra,
    })
    .expect(201);
  return sessionSchema.parse(res.body[0]);
}

export async function startAttempt(
  fixture: ExamFixture,
  sessionId: string,
  client = fixture.learner,
) {
  const res = await client.post(`/api/sessions/${sessionId}/start`).send({});
  return startResultSchema.parse(res.body).attemptId;
}
