import {
  bankQuestionSchema,
  DEFAULT_SESSION_CONFIG,
  examDetailSchema,
  sessionSchema,
  type CreateSessionsInput,
  type SessionView,
} from '@app/shared';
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
let termId: string;
let subjectId: string;
let classA: string;
let classB: string;
let examId: string;

async function makeTeacher(email: string, name: string) {
  const client = await signUpVerified(app, ctx, { email, name });
  await ctx.prisma.user.update({ where: { email }, data: { role: 'nguoi_day' } });
  return client;
}

async function readyExam(client: Browser, subject: string) {
  const question = bankQuestionSchema.parse(
    (
      await client
        .post('/api/questions')
        .send({
          subjectId: subject,
          draft: {
            type: 'mot_dap_an',
            stem: `Câu ${Math.random()}`,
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
  const exam = examDetailSchema.parse(
    (await client.post('/api/exams').send({ subjectId: subject, title: 'Giữa kì' }).expect(201))
      .body,
  );
  await client
    .patch(`/api/exams/${exam.id}`)
    .send({ items: [{ questionId: question.id }], status: 'san_sang' })
    .expect(200);
  return exam.id;
}

beforeEach(async () => {
  await ctx.reset();
  tuan = await makeTeacher('tuan@example.com', 'Đào Minh Tuấn');
  lan = await makeTeacher('lan@example.com', 'Lê Thị Lan');
  learner = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  tuanId = (await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'tuan@example.com' } })).id;
  const year = await ctx.prisma.academicYear.create({
    data: {
      name: '2026–2027',
      startDate: new Date('2026-08-01T00:00:00Z'),
      endDate: new Date('2027-07-31T00:00:00Z'),
    },
  });
  termId = (
    await ctx.prisma.term.create({
      data: {
        academicYearId: year.id,
        name: 'Học kì 1',
        startDate: new Date('2026-08-01T00:00:00Z'),
        endDate: new Date('2027-01-17T00:00:00Z'),
      },
    })
  ).id;
  subjectId = (await ctx.prisma.subject.create({ data: { code: 'CNPM', name: 'CNPM' } })).id;
  const makeClass = async (name: string) =>
    (await tuan.post('/api/classes').send({ termId, subjectId, name }).expect(201)).body
      .id as string;
  classA = await makeClass('Nhóm 01');
  classB = await makeClass('Nhóm 02');
  examId = await readyExam(tuan, subjectId);
});
afterAll(() => ctx.close());

const minutesFromNow = (n: number) =>
  new Date(ctx.clock.now().getTime() + n * 60_000).toISOString();

const schedule = (extra: Partial<CreateSessionsInput> = {}): CreateSessionsInput => ({
  examId,
  classroomIds: [classA],
  assignAt: null,
  openAt: minutesFromNow(60),
  closeAt: minutesFromNow(120),
  durationMinutes: 45,
  ...extra,
});

async function createSessions(extra: Partial<CreateSessionsInput> = {}, client = tuan) {
  const res = await client.post('/api/sessions').send(schedule(extra)).expect(201);
  return (res.body as unknown[]).map((item) => sessionSchema.parse(item));
}

/** The body of a PATCH: the session as it is, with some fields changed. */
const asUpdate = (session: SessionView, changes: Record<string, unknown> = {}) => ({
  title: session.title,
  assignAt: session.assignAt,
  openAt: session.openAt,
  closeAt: session.closeAt,
  durationMinutes: session.durationMinutes,
  lateFullTime: session.lateFullTime,
  maxAttempts: session.maxAttempts,
  config: session.config,
  ...changes,
});

const auditOf = (action: string) =>
  ctx.prisma.auditLog.findMany({ where: { action }, orderBy: { at: 'asc' } });

describe('US-22 criterion 1 · one session per chosen class', () => {
  it('creates two sessions for two classes, each tied to one class', async () => {
    const sessions = await createSessions({ classroomIds: [classA, classB] });
    expect(sessions.map((session) => session.classroom.id).sort()).toEqual([classA, classB].sort());
    for (const session of sessions) {
      expect(session).toMatchObject({
        title: 'Giữa kì',
        exam: { id: examId, title: 'Giữa kì' },
        classroom: { termId },
        state: 'da_giao',
        cancelledAt: null,
      });
    }
    expect(await ctx.prisma.examSession.count()).toBe(2);
    expect(await auditOf('session.create')).toHaveLength(2);
  });

  it('lists the sessions of the chosen term, with their state from the server clock', async () => {
    await createSessions({ title: 'Ca sáng', assignAt: minutesFromNow(30) });
    const list = async () =>
      ((await tuan.get('/api/sessions').query({ termId }).expect(200)).body as unknown[]).map(
        (item) => sessionSchema.parse(item),
      );
    expect((await list()).map((session) => [session.title, session.state])).toEqual([
      ['Ca sáng', 'chua_giao'],
    ]);
    ctx.clock.advance(61 * 60_000);
    expect((await list())[0]?.state).toBe('dang_mo');
    ctx.clock.advance(60 * 60_000);
    // Closed, and nobody is working: over (US-21 criterion 5).
    expect((await list())[0]?.state).toBe('da_ket_thuc');
    await lan.get('/api/sessions').query({ termId }).expect(200, []);
  });

  it('refuses a class the teacher does not teach, and an exam that is not theirs', async () => {
    const lanClass = (
      await lan.post('/api/classes').send({ termId, subjectId, name: 'Của Lan' }).expect(201)
    ).body.id;
    await tuan
      .post('/api/sessions')
      .send(schedule({ classroomIds: [classA, lanClass] }))
      .expect(403);
    const lanExam = await readyExam(lan, subjectId);
    await tuan
      .post('/api/sessions')
      .send(schedule({ examId: lanExam }))
      .expect(403);
    expect(await ctx.prisma.examSession.count()).toBe(0);
  });

  it('refuses an exam still in draft, or of another subject than the class', async () => {
    const draft = examDetailSchema.parse(
      (await tuan.post('/api/exams').send({ subjectId, title: 'Nháp' }).expect(201)).body,
    );
    const res = await tuan
      .post('/api/sessions')
      .send(schedule({ examId: draft.id }))
      .expect(409);
    expect(res.body.error).toMatchObject({ code: 'EXAM_NOT_READY' });

    const otherSubject = (await ctx.prisma.subject.create({ data: { code: 'CSDL', name: 'CSDL' } }))
      .id;
    const otherExam = await readyExam(tuan, otherSubject);
    const mismatch = await tuan
      .post('/api/sessions')
      .send(schedule({ examId: otherExam }))
      .expect(400);
    expect(mismatch.body.error.details[0]).toMatchObject({ path: 'classroomIds' });
  });

  it('refuses a finished term, a close time already past, and broken times', async () => {
    await tuan
      .post('/api/sessions')
      .send(schedule({ closeAt: minutesFromNow(-1), openAt: minutesFromNow(-30) }))
      .expect(400);
    const broken = await tuan
      .post('/api/sessions')
      .send(schedule({ assignAt: minutesFromNow(90) }))
      .expect(400);
    expect(broken.body.error.details).toEqual([
      { path: 'assignAt', message: 'Giờ giao không được sau giờ mở.' },
    ]);
    await ctx.prisma.term.update({ where: { id: termId }, data: { status: 'da_ket_thuc' } });
    const closed = await tuan.post('/api/sessions').send(schedule()).expect(409);
    expect(closed.body.error.code).toBe('TERM_CLOSED');
  });

  it('locks the exam’s questions once its session has opened (US-20 criterion 3)', async () => {
    await createSessions({ openAt: minutesFromNow(-1) });
    expect(
      examDetailSchema.parse((await tuan.get(`/api/exams/${examId}`).expect(200)).body).locked,
    ).toBe(true);
  });
});

describe('US-22 criterion 2 · defaults', () => {
  it('fills every default the form starts from', async () => {
    const [session] = await createSessions();
    expect(session).toMatchObject({
      lateFullTime: true,
      maxAttempts: 1,
      config: DEFAULT_SESSION_CONFIG,
    });
    const row = await ctx.prisma.examSession.findUniqueOrThrow({ where: { id: session!.id } });
    expect(row.config).toEqual(DEFAULT_SESSION_CONFIG);
  });
});

describe('US-22 criterion 4 · changing the schedule', () => {
  it('changes anything before the open time, and logs the change', async () => {
    const [session] = await createSessions();
    const res = await tuan
      .patch(`/api/sessions/${session!.id}`)
      .send(
        asUpdate(session!, {
          title: 'Ca chiều',
          openAt: minutesFromNow(90),
          closeAt: minutesFromNow(150),
          durationMinutes: 30,
          maxAttempts: 2,
          config: { ...session!.config, review: 'bai_lam' },
        }),
      )
      .expect(200);
    expect(sessionSchema.parse(res.body)).toMatchObject({
      title: 'Ca chiều',
      durationMinutes: 30,
      maxAttempts: 2,
      config: { review: 'bai_lam' },
    });
    const [entry] = await auditOf('session.update');
    expect(entry).toMatchObject({ actorId: tuanId, entity: 'session', entityId: session!.id });
    expect(entry!.details).toMatchObject({
      before: { title: 'Giữa kì', durationMinutes: 45 },
      after: { title: 'Ca chiều', durationMinutes: 30 },
    });
  });

  it('after the open time only lets the close time move later', async () => {
    const [session] = await createSessions({ openAt: minutesFromNow(-5) });
    const later = minutesFromNow(180);
    await tuan
      .patch(`/api/sessions/${session!.id}`)
      .send(asUpdate(session!, { closeAt: later }))
      .expect(200);

    const refused = async (changes: Record<string, unknown>) => {
      const res = await tuan
        .patch(`/api/sessions/${session!.id}`)
        .send(asUpdate({ ...session!, closeAt: later }, changes))
        .expect(409);
      expect(res.body.error).toMatchObject({ code: 'SESSION_STARTED' });
    };
    await refused({ closeAt: minutesFromNow(150) });
    await refused({ durationMinutes: 60 });
    await refused({ openAt: minutesFromNow(-1) });
    await refused({ config: { ...session!.config, shuffleQuestions: false } });
    await refused({ title: 'Đổi tên' });
    expect(await auditOf('session.update')).toHaveLength(1);
  });

  it('is changed by the teacher of the class only', async () => {
    const [session] = await createSessions();
    await lan.patch(`/api/sessions/${session!.id}`).send(asUpdate(session!)).expect(403);
    await lan.get(`/api/sessions/${session!.id}`).expect(403);
    await tuan.get(`/api/sessions/${session!.id}`).expect(200);
    await learner.get(`/api/sessions/${session!.id}`).expect(403);
    await learner.post('/api/sessions').send(schedule()).expect(403);
    await browser(app).get('/api/sessions').query({ termId }).expect(401);
    await tuan.get('/api/sessions/khong-co').expect(404);
  });
});

describe('US-22 · the cases around the criteria', () => {
  async function attemptIn(sessionId: string, extraMinutes = 0) {
    const learnerId = (
      await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'an@example.com' } })
    ).id;
    await ctx.prisma.attempt.create({
      data: {
        examSessionId: sessionId,
        learnerId,
        permutation: {},
        device: 'may_tinh',
        startedAt: ctx.clock.now(),
        deadlineAt: new Date(ctx.clock.now().getTime() + 45 * 60_000),
        extraMinutes,
      },
    });
  }

  it('stays open for entries past the close time while someone is still working', async () => {
    const [session] = await createSessions({
      openAt: minutesFromNow(-10),
      closeAt: minutesFromNow(5),
    });
    await attemptIn(session!.id, 10);
    ctx.clock.advance(6 * 60_000);
    const view = sessionSchema.parse(
      (await tuan.get(`/api/sessions/${session!.id}`).expect(200)).body,
    );
    expect(view.state).toBe('dong_vao_thi');
    // Close + 45 minutes + the 10 extra minutes of one learner.
    expect(view.endsAt).toBe(
      new Date(new Date(session!.closeAt).getTime() + 55 * 60_000).toISOString(),
    );
    await tuan.post(`/api/sessions/${session!.id}/cancel`).expect(200);
  });

  it('lets an administrator schedule and change the session of any class', async () => {
    const admin = await signUpVerified(app, ctx, { email: 'qt@example.com', name: 'Quản trị' });
    await ctx.prisma.user.update({
      where: { email: 'qt@example.com' },
      data: { role: 'quan_tri' },
    });
    const [session] = await createSessions({}, tuan);
    await admin
      .patch(`/api/sessions/${session!.id}`)
      .send(asUpdate(session!, { title: 'Do quản trị sửa' }))
      .expect(200);
  });

  it('accepts the same close time after the open time, and refuses a close time already past', async () => {
    const [open] = await createSessions({ openAt: minutesFromNow(-5) });
    await tuan.patch(`/api/sessions/${open!.id}`).send(asUpdate(open!)).expect(200);
    const [later] = await createSessions();
    const past = await tuan
      .patch(`/api/sessions/${later!.id}`)
      .send(asUpdate(later!, { openAt: minutesFromNow(-30), closeAt: minutesFromNow(-1) }))
      .expect(400);
    expect(past.body.error.details).toEqual([{ path: 'closeAt', message: 'Giờ đóng đã qua.' }]);
  });
});

describe('US-22 criterion 5 · cancelling', () => {
  it('cancels a session once, logs it, and leaves it unchangeable', async () => {
    const [session] = await createSessions({ openAt: minutesFromNow(-5) });
    const res = await tuan.post(`/api/sessions/${session!.id}/cancel`).expect(200);
    expect(sessionSchema.parse(res.body)).toMatchObject({
      state: 'da_huy',
      cancelledAt: ctx.clock.now().toISOString(),
    });
    expect(await auditOf('session.cancel')).toHaveLength(1);
    await tuan.post(`/api/sessions/${session!.id}/cancel`).expect(409);
    await tuan
      .patch(`/api/sessions/${session!.id}`)
      .send(asUpdate(session!, { closeAt: minutesFromNow(300) }))
      .expect(409);
    await lan.post(`/api/sessions/${session!.id}/cancel`).expect(403);
  });

  it('cannot cancel a session that has ended', async () => {
    const [session] = await createSessions({
      openAt: minutesFromNow(-50),
      closeAt: minutesFromNow(1),
    });
    ctx.clock.advance(2 * 60_000);
    const res = await tuan.post(`/api/sessions/${session!.id}/cancel`).expect(409);
    expect(res.body.error.code).toBe('SESSION_ENDED');
  });
});
