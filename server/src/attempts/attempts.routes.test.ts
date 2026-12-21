import {
  attemptViewSchema,
  saveAnswersResultSchema,
  bankQuestionSchema,
  examDetailSchema,
  prepareSchema,
  sessionSchema,
  startResultSchema,
  type CreateSessionsInput,
  type QuestionDraft,
} from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { agreeToProctoring, browser, signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);

const DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
const PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';

let tuan: Browser;
let an: Browser;
let binh: Browser;
let anId: string;
let classId: string;
let examId: string;
const questionIds: string[] = [];

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `Lựa chọn ${id}` }));
const DRAFTS: QuestionDraft[] = [
  { type: 'mot_dap_an', stem: 'Câu một', options: opts('a', 'b', 'c'), correct: 'b', points: 1 },
  {
    type: 'nhieu_dap_an',
    stem: 'Câu hai',
    options: opts('a', 'b', 'c', 'd'),
    correct: ['a', 'c'],
    points: 2,
  },
  {
    type: 'noi_cap',
    stem: 'Câu ba',
    left: opts('l1', 'l2'),
    right: opts('r1', 'r2', 'r3'),
    correct: { l1: 'r1', l2: 'r2' },
    points: 1,
  },
];

beforeEach(async () => {
  await ctx.reset();
  tuan = await signUpVerified(app, ctx, { email: 'tuan@example.com', name: 'Đào Minh Tuấn' });
  await ctx.prisma.user.update({
    where: { email: 'tuan@example.com' },
    data: { role: 'nguoi_day' },
  });
  an = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  binh = await signUpVerified(app, ctx, { email: 'binh@example.com', name: 'Trần Thị Bình' });
  anId = (await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'an@example.com' } })).id;
  await agreeToProctoring(an);
  await agreeToProctoring(binh);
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
    await tuan.post('/api/classes').send({ termId, subjectId, name: 'Nhóm 01' }).expect(201)
  ).body as { id: string; joinCode: string };
  classId = classroom.id;
  await an.post('/api/classes/join').send({ code: classroom.joinCode }).expect(200);

  questionIds.length = 0;
  for (const draft of DRAFTS) {
    const res = await tuan.post('/api/questions').send({ subjectId, draft }).expect(201);
    questionIds.push(bankQuestionSchema.parse(res.body).id);
  }
  examId = examDetailSchema.parse(
    (await tuan.post('/api/exams').send({ subjectId, title: 'Giữa kì' }).expect(201)).body,
  ).id;
  await tuan
    .patch(`/api/exams/${examId}`)
    .send({
      items: questionIds.map((questionId, index) => ({ questionId, points: index + 1 })),
      status: 'san_sang',
    })
    .expect(200);
});
afterAll(() => ctx.close());

const minutesFromNow = (n: number) =>
  new Date(ctx.clock.now().getTime() + n * 60_000).toISOString();

async function session(extra: Partial<CreateSessionsInput> = {}) {
  const res = await tuan
    .post('/api/sessions')
    .send({
      examId,
      classroomIds: [classId],
      assignAt: null,
      openAt: minutesFromNow(-5),
      closeAt: minutesFromNow(60),
      durationMinutes: 45,
      ...extra,
    })
    .expect(201);
  return sessionSchema.parse(res.body[0]);
}

const prepare = async (id: string, agent = DESKTOP, client = an) =>
  prepareSchema.parse(
    (await client.get(`/api/sessions/${id}/prepare`).set('User-Agent', agent).expect(200)).body,
  );
const start = (id: string, agent = DESKTOP, client = an) =>
  client.post(`/api/sessions/${id}/start`).set('User-Agent', agent).send({});

describe('US-26 criterion 1 · before the open time', () => {
  it('shows the session with the start blocked and the server time to count down from', async () => {
    const coming = await session({ openAt: minutesFromNow(30), closeAt: minutesFromNow(90) });
    const view = await prepare(coming.id);
    expect(view).toMatchObject({
      session: {
        title: 'Giữa kì',
        classroomName: 'Nhóm 01',
        subjectName: 'CNPM',
        durationMinutes: 45,
        maxAttempts: 1,
        questionCount: 3,
        devices: 'ca_hai',
        proctoring: { enabled: true, camera: 'bat_buoc_may_tinh', fullscreen: true },
      },
      state: 'da_giao',
      serverTime: ctx.clock.now().toISOString(),
      device: 'may_tinh',
      attemptsUsed: 0,
      activeAttemptId: null,
      blocked: 'chua_mo',
    });
    const refused = await start(coming.id).expect(409);
    expect(refused.body.error).toMatchObject({
      code: 'START_BLOCKED',
      details: { reason: 'chua_mo' },
    });

    ctx.clock.advance(31 * 60_000);
    expect((await prepare(coming.id)).blocked).toBeNull();
  });
});

describe('US-26 criterion 2 · starting an attempt', () => {
  it('creates the attempt with its permutation, deadline and device, and gives the exam without answers', async () => {
    const open = await session();
    const res = await start(open.id).expect(201);
    const { attemptId, resumed } = startResultSchema.parse(res.body);
    expect(resumed).toBe(false);

    const row = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(row).toMatchObject({
      examSessionId: open.id,
      learnerId: anId,
      attemptNo: 1,
      status: 'dang_lam',
      device: 'may_tinh',
      startedAt: ctx.clock.now(),
      deadlineAt: new Date(ctx.clock.now().getTime() + 45 * 60_000),
    });
    const permutation = row.permutation as { seed: string; questions: string[] };
    expect(permutation.seed).toMatch(/^[0-9a-f]{32}$/);
    expect([...permutation.questions].sort()).toEqual([...questionIds].sort());

    const view = attemptViewSchema.parse(
      (await an.get(`/api/attempts/${attemptId}`).expect(200)).body,
    );
    expect(view).toMatchObject({
      sessionId: open.id,
      title: 'Giữa kì',
      status: 'dang_lam',
      deadlineAt: row.deadlineAt.toISOString(),
      serverTime: ctx.clock.now().toISOString(),
      violationCount: 0,
      answers: [],
    });
    // In the attempt's own order, worth what the exam says.
    expect(view.questions.map((question) => question.id)).toEqual(permutation.questions);
    const points = Object.fromEntries(view.questions.map((q) => [q.id, q.points]));
    expect(points).toEqual({ [questionIds[0]!]: 1, [questionIds[1]!]: 2, [questionIds[2]!]: 3 });
    // Never the answer.
    expect(JSON.stringify(view)).not.toMatch(/correct|partialCredit|answerKey/);
  });

  it('keeps the teacher’s order when the session does not shuffle', async () => {
    const plain = await session({
      config: { shuffleQuestions: false, shuffleOptions: false },
    });
    const { attemptId } = startResultSchema.parse((await start(plain.id).expect(201)).body);
    const view = attemptViewSchema.parse(
      (await an.get(`/api/attempts/${attemptId}`).expect(200)).body,
    );
    expect(view.questions.map((question) => question.id)).toEqual(questionIds);
    const first = view.questions[0]!.content as { options: { id: string }[] };
    expect(first.options.map((option) => option.id)).toEqual(['a', 'b', 'c']);
  });

  it('cuts the deadline at the close time when late starts do not keep the full duration', async () => {
    const cut = await session({ closeAt: minutesFromNow(20), lateFullTime: false });
    const { attemptId } = startResultSchema.parse((await start(cut.id).expect(201)).body);
    const row = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(row.deadlineAt.toISOString()).toBe(cut.closeAt);
  });

  it('revokes the previous tab and applies the new device rules after confirmation', async () => {
    const open = await session();
    const first = await start(open.id, PHONE).expect(201);
    const path = '/api/attempts/' + first.body.attemptId;
    const transfer = () =>
      an
        .post('/api/sessions/' + open.id + '/start')
        .set('User-Agent', DESKTOP)
        .set('X-Exam-Tab', 'second');
    await transfer().send({}).expect(409);
    await transfer().send({ transferVersion: 0 }).expect(200);
    await an.get(path).expect(409);
    await an.get(path + '/owner').expect(409);
    await an
      .put(path + '/answers')
      .send({
        answers: [
          {
            questionId: questionIds[0],
            response: { choice: 'b' },
            savedAt: ctx.clock.now().toISOString(),
          },
        ],
      })
      .expect(409);
    const login = await ctx.prisma.session.findFirstOrThrow({ where: { userId: anId } });
    const actor = { id: anId, role: 'nguoi_hoc' as const, sessionId: login.id };
    const event = {
      type: '04',
      at: ctx.clock.now().toISOString(),
      attemptId: first.body.attemptId,
    };
    expect(await ctx.container.proctoring.receive(actor, event)).toBe(false);
    expect(await ctx.container.proctoring.receive(actor, { ...event, tab: 'second' })).toBe(true);
    await an
      .post(path + '/submit')
      .send({ method: 'nguoi_hoc' })
      .expect(409);
    const view = await an.get(path).set('X-Exam-Tab', 'second').expect(200);
    expect(view.body.device).toBe('may_tinh');
    expect(view.body.activeKey).toBeUndefined();
    await an
      .post('/api/sessions/' + open.id + '/start')
      .send({ transferVersion: 0 })
      .expect(409);
  });

  it('records a phone as such', async () => {
    const open = await session();
    const { attemptId } = startResultSchema.parse((await start(open.id, PHONE).expect(201)).body);
    expect((await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).device).toBe(
      'dien_thoai',
    );
  });
});

describe('US-26 criterion 3 · coming back to an attempt in progress', () => {
  it('gives back the same attempt with what was saved', async () => {
    const open = await session({ maxAttempts: 2 });
    const first = startResultSchema.parse((await start(open.id).expect(201)).body);
    await ctx.prisma.answer.create({
      data: {
        attemptId: first.attemptId,
        questionId: questionIds[0]!,
        response: { choice: 'b' },
        savedAt: ctx.clock.now(),
        flagged: true,
      },
    });
    ctx.clock.advance(60_000);
    const again = startResultSchema.parse((await start(open.id).expect(200)).body);
    expect(again).toEqual({ attemptId: first.attemptId, resumed: true });
    expect(await ctx.prisma.attempt.count()).toBe(1);
    expect((await prepare(open.id)).activeAttemptId).toBe(first.attemptId);

    const view = attemptViewSchema.parse(
      (await an.get(`/api/attempts/${first.attemptId}`).expect(200)).body,
    );
    expect(view.answers).toEqual([
      {
        questionId: questionIds[0],
        response: { choice: 'b' },
        savedAt: new Date(ctx.clock.now().getTime() - 60_000).toISOString(),
        flagged: true,
      },
    ]);
  });

  it('starts a second attempt only once the first is over, if allowed', async () => {
    const open = await session({ maxAttempts: 2 });
    const first = startResultSchema.parse((await start(open.id).expect(201)).body);
    await ctx.prisma.attempt.update({ where: { id: first.attemptId }, data: { status: 'da_nop' } });
    const second = startResultSchema.parse((await start(open.id).expect(201)).body);
    expect(second.attemptId).not.toBe(first.attemptId);
    expect(
      (await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: second.attemptId } })).attemptNo,
    ).toBe(2);
  });

  it('starts a whole class at once without running out of database connections', async () => {
    const open = await session();
    const classroom = await ctx.prisma.classroom.findUniqueOrThrow({ where: { id: classId } });
    const learners: Browser[] = [];
    // More than the pool's 10 connections, all pressing Start together.
    for (let i = 0; i < 12; i++) {
      const client = await signUpVerified(app, ctx, {
        email: `hs${i}@example.com`,
        name: `HS ${i}`,
      });
      await agreeToProctoring(client);
      await client.post('/api/classes/join').send({ code: classroom.joinCode }).expect(200);
      learners.push(client);
    }
    const results = await Promise.all(learners.map((client) => start(open.id, DESKTOP, client)));
    expect(results.map((res) => res.status)).toEqual(learners.map(() => 201));
    expect(await ctx.prisma.attempt.count()).toBe(12);
  }, 60_000);

  it('makes only one attempt when Start is pressed twice at once', async () => {
    const open = await session();
    const [a, b] = await Promise.all([start(open.id), start(open.id)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(await ctx.prisma.attempt.count()).toBe(1);
  });
});

describe('US-26 criterion 4 · computer-only sessions', () => {
  it('blocks a phone, with the reason', async () => {
    const desktopOnly = await session({ config: { devices: 'chi_may_tinh' } });
    expect((await prepare(desktopOnly.id, PHONE)).blocked).toBe('sai_thiet_bi');
    const res = await start(desktopOnly.id, PHONE).expect(409);
    expect(res.body.error).toMatchObject({
      code: 'START_BLOCKED',
      message: expect.stringContaining('chỉ làm được trên máy tính'),
    });
    await start(desktopOnly.id, DESKTOP).expect(201);
  });
});

describe('US-26 criterion 5 · refusals', () => {
  it('refuses after the close time, once every attempt is used, and when cancelled', async () => {
    const closing = await session({ closeAt: minutesFromNow(1) });
    ctx.clock.advance(2 * 60_000);
    expect((await start(closing.id).expect(409)).body.error.details.reason).toBe('da_dong');

    const once = await session();
    const { attemptId } = startResultSchema.parse((await start(once.id).expect(201)).body);
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { status: 'da_nop' } });
    expect((await start(once.id).expect(409)).body.error.details.reason).toBe('het_luot');
    expect((await prepare(once.id)).blocked).toBe('het_luot');

    const cancelled = await session();
    await tuan.post(`/api/sessions/${cancelled.id}/cancel`).expect(200);
    expect((await start(cancelled.id).expect(409)).body.error.details.reason).toBe('da_huy');
  });

  it('refuses a learner who is not in the class, and a session not assigned yet', async () => {
    const open = await session();
    await binh.get(`/api/sessions/${open.id}/prepare`).expect(403);
    await start(open.id, DESKTOP, binh).expect(403);

    const hidden = await session({
      assignAt: minutesFromNow(10),
      openAt: minutesFromNow(20),
      closeAt: minutesFromNow(80),
    });
    await an.get(`/api/sessions/${hidden.id}/prepare`).expect(404);
  });

  it('lets a learner removed from the class still open their own attempt', async () => {
    const open = await session();
    const { attemptId } = startResultSchema.parse((await start(open.id).expect(201)).body);
    await tuan.delete(`/api/classes/${classId}/members/${anId}`).expect(204);
    await an.get(`/api/attempts/${attemptId}`).expect(200);
    await an.get(`/api/sessions/${open.id}/prepare`).expect(403);
  });

  it('keeps an attempt to its learner', async () => {
    const open = await session();
    const { attemptId } = startResultSchema.parse((await start(open.id).expect(201)).body);
    await binh.get(`/api/attempts/${attemptId}`).expect(403);
    await tuan.get(`/api/attempts/${attemptId}`).expect(403);
    await tuan.post(`/api/sessions/${open.id}/start`).send({}).expect(403);
    await browser(app).get(`/api/attempts/${attemptId}`).expect(401);
    await an.get('/api/attempts/khong-co').expect(404);
  });
});

describe('US-28 · saving answers on the server', () => {
  async function started() {
    const open = await session();
    const { attemptId } = startResultSchema.parse((await start(open.id).expect(201)).body);
    return attemptId;
  }
  const save = (attemptId: string, answers: unknown[], client = an) =>
    client.put(`/api/attempts/${attemptId}/answers`).send({ answers });
  const at = (seconds: number) =>
    new Date(ctx.clock.now().getTime() + seconds * 1000).toISOString();
  const stored = (attemptId: string) =>
    ctx.prisma.answer.findMany({ where: { attemptId }, orderBy: { questionId: 'asc' } });

  it('stores a batch of answers and says when (criterion 2)', async () => {
    const attemptId = await started();
    const res = await save(attemptId, [
      { questionId: questionIds[0], response: { choice: 'b' }, savedAt: at(0) },
      {
        questionId: questionIds[1],
        response: { choices: ['a', 'c'] },
        savedAt: at(0),
        flagged: true,
      },
    ]).expect(200);
    expect(saveAnswersResultSchema.parse(res.body)).toEqual({
      savedAt: ctx.clock.now().toISOString(),
      stored: 2,
    });
    const view = attemptViewSchema.parse(
      (await an.get(`/api/attempts/${attemptId}`).expect(200)).body,
    );
    expect(view.answers.find((item) => item.questionId === questionIds[1])).toMatchObject({
      response: { choices: ['a', 'c'] },
      flagged: true,
    });
  });

  it('keeps the latest answer by its time, whatever order the saves arrive in (criterion 3)', async () => {
    const attemptId = await started();
    ctx.clock.advance(120_000);
    await save(attemptId, [
      { questionId: questionIds[0], response: { choice: 'c' }, savedAt: at(-10) },
    ]).expect(200);
    // An older answer sent after a network loss does not overwrite the newer one.
    const late = await save(attemptId, [
      { questionId: questionIds[0], response: { choice: 'a' }, savedAt: at(-60) },
    ]).expect(200);
    expect(late.body.stored).toBe(0);
    expect((await stored(attemptId))[0]?.response).toEqual({ choice: 'c' });
  });

  it('does not take a time from the future: a wrong device clock cannot win', async () => {
    const attemptId = await started();
    await save(attemptId, [
      { questionId: questionIds[0], response: { choice: 'a' }, savedAt: at(3600) },
    ]).expect(200);
    expect((await stored(attemptId))[0]?.savedAt).toEqual(ctx.clock.now());
    ctx.clock.advance(1000);
    await save(attemptId, [
      { questionId: questionIds[0], response: { choice: 'b' }, savedAt: at(0) },
    ]).expect(200);
    expect((await stored(attemptId))[0]?.response).toEqual({ choice: 'b' });
  });

  it('refuses a question not in the exam, or an answer of the wrong shape', async () => {
    const attemptId = await started();
    await save(attemptId, [
      { questionId: 'khong-co', response: { choice: 'a' }, savedAt: at(0) },
    ]).expect(400);
    const wrong = await save(attemptId, [
      { questionId: questionIds[2], response: { choice: 'a' }, savedAt: at(0) },
    ]).expect(400);
    expect(wrong.body.error.details[0]).toMatchObject({ path: 'answers.0.response' });
    expect(await stored(attemptId)).toEqual([]);
  });

  it('takes saves until a minute after the deadline, then refuses them (US-29 criterion 4)', async () => {
    const attemptId = await started();
    ctx.clock.advance(45 * 60_000 + 59_000);
    await save(attemptId, [
      { questionId: questionIds[0], response: { choice: 'b' }, savedAt: at(0) },
    ]).expect(200);
    ctx.clock.advance(2000);
    const res = await save(attemptId, [
      { questionId: questionIds[0], response: { choice: 'a' }, savedAt: at(0) },
    ]).expect(409);
    expect(res.body.error.code).toBe('ATTEMPT_CLOSED');
  });

  it('does not take an answer given after the deadline, even within the grace minute', async () => {
    const attemptId = await started();
    ctx.clock.advance(45 * 60_000 + 30_000);
    const res = await save(attemptId, [
      { questionId: questionIds[0], response: { choice: 'b' }, savedAt: at(-60) },
      { questionId: questionIds[1], response: { choices: ['a'] }, savedAt: at(0) },
    ]).expect(200);
    expect(res.body.stored).toBe(1);
    expect((await stored(attemptId)).map((answer) => answer.questionId)).toEqual(
      [questionIds[0]].sort(),
    );
  });

  it('refuses saves to a submitted attempt, and to someone else’s', async () => {
    const attemptId = await started();
    await save(
      attemptId,
      [{ questionId: questionIds[0], response: { choice: 'b' }, savedAt: at(0) }],
      binh,
    ).expect(403);
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { status: 'da_nop' } });
    await save(attemptId, [
      { questionId: questionIds[0], response: { choice: 'b' }, savedAt: at(0) },
    ]).expect(409);
  });
});
