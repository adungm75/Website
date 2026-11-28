import {
  bankQuestionSchema,
  examDetailSchema,
  learnerSessionSchema,
  sessionSchema,
  type CreateSessionsInput,
} from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { browser, signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);

let tuan: Browser;
let an: Browser;
let anId: string;
let termId: string;
let otherTermId: string;
let subjectId: string;
let classA: { id: string; joinCode: string };
let classB: { id: string; joinCode: string };
let examId: string;

beforeEach(async () => {
  await ctx.reset();
  tuan = await signUpVerified(app, ctx, { email: 'tuan@example.com', name: 'Đào Minh Tuấn' });
  await ctx.prisma.user.update({
    where: { email: 'tuan@example.com' },
    data: { role: 'nguoi_day' },
  });
  an = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  anId = (await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'an@example.com' } })).id;
  const year = await ctx.prisma.academicYear.create({
    data: {
      name: '2026–2027',
      startDate: new Date('2026-08-01T00:00:00Z'),
      endDate: new Date('2027-07-31T00:00:00Z'),
    },
  });
  const term = (name: string, start: string, end: string) =>
    ctx.prisma.term.create({
      data: {
        academicYearId: year.id,
        name,
        startDate: new Date(`${start}T00:00:00Z`),
        endDate: new Date(`${end}T00:00:00Z`),
      },
    });
  termId = (await term('Học kì 1', '2026-08-01', '2027-01-17')).id;
  otherTermId = (await term('Học kì 2', '2027-01-18', '2027-06-30')).id;
  subjectId = (await ctx.prisma.subject.create({ data: { code: 'CNPM', name: 'CNPM' } })).id;
  const makeClass = async (name: string, term = termId) =>
    (await tuan.post('/api/classes').send({ termId: term, subjectId, name }).expect(201)).body as {
      id: string;
      joinCode: string;
    };
  classA = await makeClass('Nhóm 01');
  classB = await makeClass('Nhóm 02');
  await an.post('/api/classes/join').send({ code: classA.joinCode }).expect(200);

  const question = bankQuestionSchema.parse(
    (
      await tuan
        .post('/api/questions')
        .send({
          subjectId,
          draft: {
            type: 'mot_dap_an',
            stem: 'Câu một',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' },
            ],
            correct: 'a',
            points: 1,
          },
        })
        .expect(201)
    ).body,
  );
  examId = examDetailSchema.parse(
    (await tuan.post('/api/exams').send({ subjectId, title: 'Giữa kì' }).expect(201)).body,
  ).id;
  await tuan
    .patch(`/api/exams/${examId}`)
    .send({ items: [{ questionId: question.id }], status: 'san_sang' })
    .expect(200);
});
afterAll(() => ctx.close());

const minutesFromNow = (n: number) =>
  new Date(ctx.clock.now().getTime() + n * 60_000).toISOString();

async function schedule(extra: Partial<CreateSessionsInput>) {
  const res = await tuan
    .post('/api/sessions')
    .send({
      examId,
      classroomIds: [classA.id],
      assignAt: null,
      openAt: minutesFromNow(60),
      closeAt: minutesFromNow(120),
      durationMinutes: 45,
      ...extra,
    })
    .expect(201);
  return sessionSchema.parse(res.body[0]);
}

const mySchedule = async (query: Record<string, string> = {}) =>
  ((await an.get('/api/me/schedule').query(query).expect(200)).body as unknown[]).map((item) =>
    learnerSessionSchema.parse(item),
  );

describe('US-25 · the learner’s schedule (H1)', () => {
  it('shows assigned sessions of the learner’s classes, not those yet to be assigned (criterion 1)', async () => {
    await schedule({ title: 'Đang mở', openAt: minutesFromNow(-5) });
    await schedule({ title: 'Sắp tới' });
    await schedule({ title: 'Chưa giao', assignAt: minutesFromNow(30) });
    await schedule({ title: 'Lớp khác', classroomIds: [classB.id] });

    const items = await mySchedule();
    expect(items.map((item) => [item.title, item.state]).sort()).toEqual([
      ['Sắp tới', 'da_giao'],
      ['Đang mở', 'dang_mo'],
    ]);
    expect(items.find((item) => item.title === 'Đang mở')).toMatchObject({
      classroom: { id: classA.id, name: 'Nhóm 01' },
      subjectName: 'CNPM',
      termId,
      durationMinutes: 45,
      attemptsUsed: 0,
      maxAttempts: 1,
    });

    // Once its assign time comes, it shows up.
    ctx.clock.advance(31 * 60_000);
    expect((await mySchedule()).map((item) => item.title)).toContain('Chưa giao');
  });

  it('keeps a cancelled or ended session in the list, as such', async () => {
    const cancelled = await schedule({ title: 'Bị hủy', openAt: minutesFromNow(-5) });
    await tuan.post(`/api/sessions/${cancelled.id}/cancel`).expect(200);
    await schedule({ title: 'Đã xong', openAt: minutesFromNow(-50), closeAt: minutesFromNow(1) });
    ctx.clock.advance(2 * 60_000);
    expect((await mySchedule()).map((item) => [item.title, item.state]).sort()).toEqual([
      ['Bị hủy', 'da_huy'],
      ['Đã xong', 'da_ket_thuc'],
    ]);
  });

  it('counts the learner’s own attempts', async () => {
    const session = await schedule({ openAt: minutesFromNow(-5) });
    await ctx.prisma.attempt.create({
      data: {
        examSessionId: session.id,
        learnerId: anId,
        status: 'da_nop',
        permutation: {},
        device: 'may_tinh',
        startedAt: ctx.clock.now(),
        deadlineAt: ctx.clock.now(),
      },
    });
    expect((await mySchedule())[0]).toMatchObject({
      attemptsUsed: 1,
      maxAttempts: 1,
      hasActiveAttempt: false,
    });
    await ctx.prisma.attempt.updateMany({ data: { status: 'dang_lam' } });
    expect((await mySchedule())[0]).toMatchObject({ attemptsUsed: 1, hasActiveAttempt: true });
  });

  it('filters by term (criterion 2)', async () => {
    const later = (
      await tuan
        .post('/api/classes')
        .send({ termId: otherTermId, subjectId, name: 'Nhóm kì 2' })
        .expect(201)
    ).body as { id: string; joinCode: string };
    await an.post('/api/classes/join').send({ code: later.joinCode }).expect(200);
    await schedule({ title: 'Kì 1' });
    await schedule({ title: 'Kì 2', classroomIds: [later.id] });

    expect((await mySchedule({ termId })).map((item) => item.title)).toEqual(['Kì 1']);
    expect((await mySchedule({ termId: otherTermId })).map((item) => item.title)).toEqual(['Kì 2']);
    expect((await mySchedule()).map((item) => item.title).sort()).toEqual(['Kì 1', 'Kì 2']);
  });

  it('forgets the sessions of a class the learner was removed from (US-14 criterion 4)', async () => {
    await schedule({ title: 'Của lớp A' });
    expect(await mySchedule()).toHaveLength(1);
    await tuan.delete(`/api/classes/${classA.id}/members/${anId}`).expect(204);
    expect(await mySchedule()).toEqual([]);
  });

  it('is empty without any class (criterion 3), and is for learners only', async () => {
    await schedule({ title: 'Của lớp A' });
    const binh = await signUpVerified(app, ctx, { email: 'binh@example.com', name: 'Bình' });
    await binh.get('/api/me/schedule').expect(200, []);
    await tuan.get('/api/me/schedule').expect(403);
    await browser(app).get('/api/me/schedule').expect(401);
  });
});
