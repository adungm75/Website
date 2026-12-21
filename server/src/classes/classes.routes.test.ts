import {
  JOIN_CODE_ALPHABET,
  MAX_FAILED_JOINS,
  classDetailSchema,
  classSummarySchema,
  learnerClassSchema,
} from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createTestContext } from '../../test/context';
import { InMemoryAttemptLimiter } from '../auth/attempt-limiter';
import { browser, signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';
import { PrismaClassesRepository } from './classes.repository';
import { ClassesService } from './classes.service';
import { XlsxSheetReader } from '../common/workbook';

const ctx = createTestContext();
const app = createApp(ctx.container);

let teacherA: Browser;
let teacherB: Browser;
let an: Browser;
let binh: Browser;
let anId: string;
let termId: string;
let subjectId: string;

async function makeTeacher(email: string, name: string) {
  const client = await signUpVerified(app, ctx, { email, name });
  await ctx.prisma.user.update({ where: { email }, data: { role: 'nguoi_day' } });
  return client;
}

beforeEach(async () => {
  await ctx.reset();
  teacherA = await makeTeacher('tuan@example.com', 'Đào Minh Tuấn');
  teacherB = await makeTeacher('lan@example.com', 'Lê Thị Lan');
  an = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  binh = await signUpVerified(app, ctx, { email: 'binh@example.com', name: 'Trần Thị Bình' });
  anId = (await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'an@example.com' } })).id;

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
  subjectId = (
    await ctx.prisma.subject.create({ data: { code: 'CNPM', name: 'Công nghệ phần mềm' } })
  ).id;
});
afterAll(() => ctx.close());

const CLASS = () => ({ termId, subjectId, name: 'Công nghệ phần mềm, nhóm 01' });

async function createClass(client: Browser = teacherA, body: object = CLASS()) {
  return classSummarySchema.parse((await client.post('/api/classes').send(body).expect(201)).body);
}

const joinCodePattern = new RegExp(`^[${JOIN_CODE_ALPHABET}]{6,8}$`);

describe('US-14 · creating a class', () => {
  it('gives a new class a unique join code of 6 to 8 characters', async () => {
    const first = await createClass();
    const second = await createClass(teacherA, { ...CLASS(), name: 'Nhóm 02' });

    expect(first).toMatchObject({
      termId,
      name: 'Công nghệ phần mềm, nhóm 01',
      subject: { id: subjectId, code: 'CNPM', name: 'Công nghệ phần mềm' },
      teacher: { name: 'Đào Minh Tuấn' },
      memberCount: 0,
      createdAt: ctx.clock.now().toISOString(),
    });
    expect(first.joinCode).toMatch(joinCodePattern);
    expect(second.joinCode).toMatch(joinCodePattern);
    expect(second.joinCode).not.toBe(first.joinCode);
  });

  it('draws another code when the first one is taken', async () => {
    const taken = (await createClass()).joinCode;
    const codes = [taken, taken, 'ZZZZZZZZ'];
    const service = new ClassesService(
      new PrismaClassesRepository(ctx.prisma),
      ctx.container.academic,
      ctx.container.auth,
      new InMemoryAttemptLimiter(ctx.clock, 10, 60_000),
      ctx.clock,
      new XlsxSheetReader(),
      { next: () => codes.shift()! },
    );
    const teacherId = (
      await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'tuan@example.com' } })
    ).id;
    const created = await service.createClass({ id: teacherId, role: 'nguoi_day' }, CLASS());
    expect(created.joinCode).toBe('ZZZZZZZZ');
  });

  it('refuses a class in a finished term', async () => {
    await ctx.prisma.term.update({ where: { id: termId }, data: { status: 'da_ket_thuc' } });
    const res = await teacherA.post('/api/classes').send(CLASS()).expect(409);
    expect(res.body.error.code).toBe('TERM_CLOSED');
    expect(await ctx.prisma.classroom.count()).toBe(0);
  });

  it('names the field of a missing subject or term', async () => {
    const noSubject = await teacherA
      .post('/api/classes')
      .send({ ...CLASS(), subjectId: 'khong-co' })
      .expect(400);
    expect(noSubject.body.error.details).toEqual([
      { path: 'subjectId', message: 'Môn học không tồn tại.' },
    ]);
    await teacherA
      .post('/api/classes')
      .send({ ...CLASS(), termId: 'khong-co' })
      .expect(404);
    await teacherA
      .post('/api/classes')
      .send({ ...CLASS(), name: ' ' })
      .expect(400);
  });

  it('is for teachers only', async () => {
    await an.post('/api/classes').send(CLASS()).expect(403);
    await browser(app).post('/api/classes').send(CLASS()).expect(401);
  });
});

describe('US-14 · a teacher sees and changes only their own classes', () => {
  it('lists the classes of the chosen term, own classes only', async () => {
    const mine = await createClass();
    await createClass(teacherB, { ...CLASS(), name: 'Lớp của cô Lan' });

    const list = z
      .array(classSummarySchema)
      .parse((await teacherA.get('/api/classes').query({ termId }).expect(200)).body);
    expect(list.map((item) => item.id)).toEqual([mine.id]);
    expect((await teacherA.get('/api/classes').query({ termId: 'khac' }).expect(200)).body).toEqual(
      [],
    );
    await teacherA.get('/api/classes').expect(400);
  });

  it("answers 403 to every call on another teacher's class", async () => {
    const theirs = await createClass(teacherB);
    await teacherA.get(`/api/classes/${theirs.id}`).expect(403);
    await teacherA.patch(`/api/classes/${theirs.id}`).send({ name: 'Đổi tên' }).expect(403);
    await teacherA.delete(`/api/classes/${theirs.id}`).expect(403);
    await teacherA.delete(`/api/classes/${theirs.id}/members/${anId}`).expect(403);
    await an.get(`/api/classes/${theirs.id}`).expect(403);
    expect((await ctx.prisma.classroom.findUniqueOrThrow({ where: { id: theirs.id } })).name).toBe(
      CLASS().name,
    );
  });

  it('renames a class and removes an empty one', async () => {
    const created = await createClass();
    const res = await teacherA
      .patch(`/api/classes/${created.id}`)
      .send({ name: 'Nhóm 01 (sáng)' })
      .expect(200);
    expect(res.body).toMatchObject({ name: 'Nhóm 01 (sáng)', joinCode: created.joinCode });

    await teacherA.delete(`/api/classes/${created.id}`).expect(204);
    await teacherA.get(`/api/classes/${created.id}`).expect(404);
  });

  it('keeps a class of a finished term as it is, but still shows it', async () => {
    const created = await createClass();
    await ctx.prisma.term.update({ where: { id: termId }, data: { status: 'da_ket_thuc' } });

    await teacherA.patch(`/api/classes/${created.id}`).send({ name: 'X' }).expect(409);
    await teacherA.delete(`/api/classes/${created.id}`).expect(409);
    await teacherA.get(`/api/classes/${created.id}`).expect(200);
    await an.post('/api/classes/join').send({ code: created.joinCode }).expect(409);
  });
});

describe('US-14 · joining with the code', () => {
  it('makes a learner a member, once', async () => {
    const created = await createClass();
    const code = ` ${created.joinCode.slice(0, 4).toLowerCase()} ${created.joinCode.slice(4)} `;

    const joined = await an.post('/api/classes/join').send({ code }).expect(200);
    expect(learnerClassSchema.parse(joined.body)).toEqual({
      id: created.id,
      termId,
      termName: 'Học kì 1 · 2026–2027',
      name: created.name,
      subject: created.subject,
      teacherName: 'Đào Minh Tuấn',
    });
    await an.post('/api/classes/join').send({ code: created.joinCode }).expect(200);
    expect(await ctx.prisma.classroomMember.count()).toBe(1);

    const mine = z
      .array(learnerClassSchema)
      .parse((await an.get('/api/me/classes').expect(200)).body);
    expect(mine.map((item) => item.id)).toEqual([created.id]);
    expect((await binh.get('/api/me/classes').expect(200)).body).toEqual([]);

    const detail = classDetailSchema.parse(
      (await teacherA.get(`/api/classes/${created.id}`).expect(200)).body,
    );
    expect(detail.memberCount).toBe(1);
    expect(detail.members).toEqual([
      {
        id: anId,
        name: 'Nguyễn Văn An',
        email: 'an@example.com',
        code: null,
        homeClass: null,
        addedAt: ctx.clock.now().toISOString(),
        pending: false,
      },
    ]);
  });

  it('says so when the code is wrong', async () => {
    await createClass();
    const res = await an.post('/api/classes/join').send({ code: 'SAIMA123' }).expect(404);
    expect(res.body.error.message).toBe('Mã tham gia không đúng. Hãy kiểm tra lại với người dạy.');
    await an.post('/api/classes/join').send({ code: '' }).expect(400);
    expect(await ctx.prisma.classroomMember.count()).toBe(0);
  });

  it('pauses a learner who keeps guessing codes', async () => {
    const created = await createClass();
    for (let attempt = 0; attempt < MAX_FAILED_JOINS; attempt++) {
      await an
        .post('/api/classes/join')
        .send({ code: `SAI${attempt}` })
        .expect(404);
    }
    const blocked = await an.post('/api/classes/join').send({ code: created.joinCode }).expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    // Someone else is not affected.
    await binh.post('/api/classes/join').send({ code: created.joinCode }).expect(200);
  });

  it('is for learners only', async () => {
    const created = await createClass();
    await teacherB.post('/api/classes/join').send({ code: created.joinCode }).expect(403);
    await browser(app).post('/api/classes/join').send({ code: created.joinCode }).expect(401);
  });
});

describe('US-14 · removing a member', () => {
  it('takes the class away from the removed learner', async () => {
    const created = await createClass();
    await an.post('/api/classes/join').send({ code: created.joinCode }).expect(200);

    await teacherA.delete(`/api/classes/${created.id}/members/${anId}`).expect(204);

    expect((await an.get('/api/me/classes').expect(200)).body).toEqual([]);
    const detail = (await teacherA.get(`/api/classes/${created.id}`).expect(200)).body;
    expect(detail.members).toEqual([]);
    // Removing someone who is not a member is a 404, not a silent success.
    await teacherA.delete(`/api/classes/${created.id}/members/${anId}`).expect(404);
  });
});

describe('US-14 · administrators, finished terms and exam sessions', () => {
  it('lets an administrator see and manage every class, and create one for a teacher', async () => {
    const admin = await signUpVerified(app, ctx, { email: 'qt@example.com', name: 'Quản Trị' });
    await ctx.prisma.user.update({
      where: { email: 'qt@example.com' },
      data: { role: 'quan_tri' },
    });
    const theirs = await createClass(teacherB);

    const list = (await admin.get('/api/classes').query({ termId }).expect(200)).body as {
      id: string;
    }[];
    expect(list.map((item) => item.id)).toEqual([theirs.id]);
    await admin.get(`/api/classes/${theirs.id}`).expect(200);
    await admin.patch(`/api/classes/${theirs.id}`).send({ name: 'Đổi tên' }).expect(200);
    // Classes belong to the people who teach them (section 8.2).
    await admin.post('/api/classes').send(CLASS()).expect(400);
    await admin
      .post('/api/classes')
      .send({ ...CLASS(), teacherId: theirs.teacher.id })
      .expect(201);
    await teacherA
      .post('/api/classes')
      .send({ ...CLASS(), teacherId: theirs.teacher.id })
      .expect(403);
  });

  it('keeps the members of a class in a finished term', async () => {
    const created = await createClass();
    await an.post('/api/classes/join').send({ code: created.joinCode }).expect(200);
    await ctx.prisma.term.update({ where: { id: termId }, data: { status: 'da_ket_thuc' } });

    const res = await teacherA.delete(`/api/classes/${created.id}/members/${anId}`).expect(409);
    expect(res.body.error.code).toBe('TERM_CLOSED');
    expect(await ctx.prisma.classroomMember.count()).toBe(1);
  });

  it('tells a learner in plain words that a finished class cannot be joined', async () => {
    const created = await createClass();
    await an.post('/api/classes/join').send({ code: created.joinCode }).expect(200);
    await ctx.prisma.term.update({ where: { id: termId }, data: { status: 'da_ket_thuc' } });

    const res = await binh.post('/api/classes/join').send({ code: created.joinCode }).expect(409);
    expect(res.body.error).toMatchObject({
      code: 'TERM_CLOSED',
      message: 'Lớp này thuộc kì học đã kết thúc, không vào được nữa.',
    });
    // Someone already in the class just gets it back.
    await an.post('/api/classes/join').send({ code: created.joinCode }).expect(200);
  });

  it('keeps a class that already has an exam session', async () => {
    const created = await createClass();
    const teacherId = created.teacher.id;
    const exam = await ctx.prisma.exam.create({
      data: { subjectId, title: 'Kiểm tra giữa kì', createdById: teacherId },
    });
    await ctx.prisma.examSession.create({
      data: {
        examId: exam.id,
        classroomId: created.id,
        title: 'Giữa kì',
        openAt: new Date('2026-11-20T01:00:00Z'),
        closeAt: new Date('2026-11-20T02:00:00Z'),
        durationMinutes: 45,
        config: {},
        createdById: teacherId,
      },
    });

    const res = await teacherA.delete(`/api/classes/${created.id}`).expect(409);
    expect(res.body.error.message).toBe('Lớp này đã có ca thi, không xóa được.');
    await teacherA.delete('/api/exams/' + exam.id).expect(409);
    await ctx.prisma.examSession.updateMany({ data: { cancelledAt: ctx.clock.now() } });
    for (const path of ['/api/classes/' + created.id, '/api/exams/' + exam.id]) {
      await teacherB.post(path + '/archive').expect(403);
      await teacherA.post(path + '/archive').expect(204);
      await teacherA.post(path + '/restore').expect(204);
    }
    expect(await ctx.prisma.examSession.count()).toBe(1);
  });

  it('adds a learner once even when the same code is sent twice at the same time', async () => {
    const created = await createClass();
    const results = await Promise.all([
      an.post('/api/classes/join').send({ code: created.joinCode }),
      an.post('/api/classes/join').send({ code: created.joinCode }),
    ]);
    expect(results.map((res) => res.status)).toEqual([200, 200]);
    expect(await ctx.prisma.classroomMember.count()).toBe(1);
  });
});
