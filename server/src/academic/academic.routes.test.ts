import {
  DATE_RANGE_MESSAGE,
  TERM_OUTSIDE_YEAR_MESSAGE,
  TERM_REOPEN_MESSAGE,
  YEAR_TOO_SHORT_MESSAGE,
  academicYearSchema,
  publicConfigSchema,
  schoolSettingsSchema,
  subjectSchema,
  termSchema,
} from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createTestContext } from '../../test/context';
import { browser, signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';

const ADMIN_EMAIL = 'admin@demo.local';
const ctx = createTestContext({ ADMIN_EMAIL });
const app = createApp(ctx.container);

let admin: Browser;
let teacher: Browser;
let learner: Browser;
let adminId: string;

beforeEach(async () => {
  await ctx.reset();
  admin = await signUpVerified(app, ctx, { email: ADMIN_EMAIL, name: 'Quản Trị Viên' });
  teacher = await signUpVerified(app, ctx, { email: 'gv@example.com', name: 'Đào Minh Tuấn' });
  learner = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  await ctx.prisma.user.update({ where: { email: 'gv@example.com' }, data: { role: 'nguoi_day' } });
  adminId = (await ctx.prisma.user.findUniqueOrThrow({ where: { email: ADMIN_EMAIL } })).id;
});
afterAll(() => ctx.close());

const YEAR = { name: '2026–2027', startDate: '2026-08-01', endDate: '2027-07-31' };
const TERM = { name: 'Học kì 1', startDate: '2026-08-01', endDate: '2027-01-17' };
const SUBJECT = { code: 'CNPM', name: 'Công nghệ phần mềm' };

async function createYear(body: object = YEAR) {
  return academicYearSchema.parse(
    (await admin.post('/api/admin/years').send(body).expect(201)).body,
  );
}
async function createTerm(academicYearId: string, body: object = TERM) {
  return termSchema.parse(
    (
      await admin
        .post('/api/admin/terms')
        .send({ academicYearId, ...body })
        .expect(201)
    ).body,
  );
}

/** The field a 400 answer points at. */
const fieldsOf = (body: { error: { details?: { path: string }[] } }) =>
  (body.error.details ?? []).map((detail) => detail.path);

describe('US-12 · school settings', () => {
  it('lets the administrator choose the kind and name of the school', async () => {
    const res = await admin
      .patch('/api/admin/school')
      .send({ schoolType: 'pho_thong', schoolName: '  Trường THPT Phan Châu Trinh ' })
      .expect(200);
    expect(schoolSettingsSchema.parse(res.body)).toEqual({
      schoolType: 'pho_thong',
      schoolName: 'Trường THPT Phan Châu Trinh',
    });

    expect((await admin.get('/api/admin/school').expect(200)).body).toEqual(res.body);
    // Every user's interface reads its wording from the public configuration.
    const config = publicConfigSchema.parse((await browser(app).get('/api/config')).body);
    expect(config).toMatchObject({
      schoolType: 'pho_thong',
      schoolName: 'Trường THPT Phan Châu Trinh',
    });
  });

  it('records the change in the audit log', async () => {
    await admin
      .patch('/api/admin/school')
      .send({ schoolType: 'dai_hoc', schoolName: 'Trường Đại học Bách khoa' })
      .expect(200);
    await admin
      .patch('/api/admin/school')
      .send({ schoolType: 'pho_thong', schoolName: 'Trường Đại học Bách khoa' })
      .expect(200);

    const log = await ctx.prisma.auditLog.findMany({ orderBy: { id: 'asc' } });
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({
      actorId: adminId,
      action: 'school.update',
      entity: 'school',
      details: {
        from: { schoolType: 'dai_hoc', schoolName: null },
        to: { schoolType: 'dai_hoc', schoolName: 'Trường Đại học Bách khoa' },
      },
      at: ctx.clock.now(),
    });
    expect(log[1]?.details).toEqual({
      from: { schoolType: 'dai_hoc', schoolName: 'Trường Đại học Bách khoa' },
      to: { schoolType: 'pho_thong', schoolName: 'Trường Đại học Bách khoa' },
    });
  });

  it('records nothing when nothing changes', async () => {
    const body = { schoolType: 'dai_hoc', schoolName: 'Trường Đại học Bách khoa' };
    await admin.patch('/api/admin/school').send(body).expect(200);
    await admin.patch('/api/admin/school').send(body).expect(200);
    expect(await ctx.prisma.auditLog.count()).toBe(1);
  });

  it('rejects an empty name or an unknown kind of school', async () => {
    const empty = await admin
      .patch('/api/admin/school')
      .send({ schoolType: 'dai_hoc', schoolName: '  ' })
      .expect(400);
    expect(fieldsOf(empty.body)).toEqual(['schoolName']);
    await admin
      .patch('/api/admin/school')
      .send({ schoolType: 'mau_giao', schoolName: 'Trường A' })
      .expect(400);
    expect(await ctx.prisma.auditLog.count()).toBe(0);
  });

  it('is closed to teachers, learners and visitors', async () => {
    const body = { schoolType: 'pho_thong', schoolName: 'Trường A' };
    await browser(app).patch('/api/admin/school').send(body).expect(401);
    await teacher.patch('/api/admin/school').send(body).expect(403);
    await learner.patch('/api/admin/school').send(body).expect(403);
    await teacher.get('/api/admin/school').expect(403);
    expect(await ctx.prisma.schoolConfig.count()).toBe(0);
  });
});

describe('US-12 · years, terms and subjects reach the teacher pickers', () => {
  it('shows what the administrator created to teachers', async () => {
    const year = await createYear();
    const term = await createTerm(year.id);
    await admin.post('/api/admin/subjects').send({ code: 'cnpm', name: 'Công nghệ phần mềm' });

    expect(term).toMatchObject({
      academicYearId: year.id,
      academicYearName: '2026–2027',
      name: 'Học kì 1',
      startDate: '2026-08-01',
      endDate: '2027-01-17',
      status: 'dang_hoc',
    });

    const terms = z.array(termSchema).parse((await teacher.get('/api/terms').expect(200)).body);
    expect(terms).toEqual([term]);
    const subjects = z
      .array(subjectSchema)
      .parse((await teacher.get('/api/subjects').expect(200)).body);
    expect(subjects).toEqual([
      { id: expect.any(String), code: 'CNPM', name: 'Công nghệ phần mềm' },
    ]);
  });

  it('lists the newest term first and subjects by code', async () => {
    const older = await createYear({
      name: '2025–2026',
      startDate: '2025-08-01',
      endDate: '2026-07-31',
    });
    const newer = await createYear();
    await createTerm(older.id, {
      name: 'Học kì 2',
      startDate: '2026-01-19',
      endDate: '2026-06-30',
    });
    await createTerm(newer.id);
    await createTerm(older.id, {
      name: 'Học kì 1',
      startDate: '2025-08-01',
      endDate: '2026-01-17',
    });
    await admin.post('/api/admin/subjects').send({ code: 'TOAN', name: 'Toán' }).expect(201);
    await admin.post('/api/admin/subjects').send(SUBJECT).expect(201);

    const terms = (await teacher.get('/api/terms').expect(200)).body as {
      name: string;
      academicYearName: string;
    }[];
    expect(terms.map((t) => `${t.name} · ${t.academicYearName}`)).toEqual([
      'Học kì 1 · 2026–2027',
      'Học kì 2 · 2025–2026',
      'Học kì 1 · 2025–2026',
    ]);
    const years = (await admin.get('/api/admin/years').expect(200)).body as { name: string }[];
    expect(years.map((y) => y.name)).toEqual(['2026–2027', '2025–2026']);
    const subjects = (await admin.get('/api/admin/subjects').expect(200)).body as {
      code: string;
    }[];
    expect(subjects.map((s) => s.code)).toEqual(['CNPM', 'TOAN']);
  });

  it('lets learners see terms but not the subject list', async () => {
    await createTerm((await createYear()).id);
    expect((await learner.get('/api/terms').expect(200)).body).toHaveLength(1);
    await learner.get('/api/subjects').expect(403);
    await browser(app).get('/api/terms').expect(401);
  });

  it('keeps every write under /api/admin closed to teachers', async () => {
    const year = await createYear();
    await teacher.post('/api/admin/years').send(YEAR).expect(403);
    await teacher.patch(`/api/admin/years/${year.id}`).send({ name: 'X' }).expect(403);
    await teacher.delete(`/api/admin/years/${year.id}`).expect(403);
    await teacher
      .post('/api/admin/terms')
      .send({ academicYearId: year.id, ...TERM })
      .expect(403);
    await teacher.post('/api/admin/subjects').send(SUBJECT).expect(403);
    await learner.get('/api/admin/years').expect(403);
    expect(await ctx.prisma.term.count()).toBe(0);
    expect(await ctx.prisma.subject.count()).toBe(0);
  });
});

describe('US-12 · a period cannot end before it starts', () => {
  it('rejects such a term and names endDate', async () => {
    const year = await createYear();
    const res = await admin
      .post('/api/admin/terms')
      .send({ academicYearId: year.id, ...TERM, startDate: '2027-01-18', endDate: '2027-01-17' })
      .expect(400);
    expect(res.body.error.details).toEqual([{ path: 'endDate', message: DATE_RANGE_MESSAGE }]);
    expect(await ctx.prisma.term.count()).toBe(0);
  });

  it('accepts a term that starts and ends on the same day', async () => {
    const year = await createYear();
    await createTerm(year.id, { name: 'Thi lại', startDate: '2027-07-01', endDate: '2027-07-01' });
  });

  it('checks the stored dates when only one of them changes', async () => {
    const term = await createTerm((await createYear()).id);
    const res = await admin
      .patch(`/api/admin/terms/${term.id}`)
      .send({ startDate: '2027-02-01' })
      .expect(400);
    expect(fieldsOf(res.body)).toEqual(['endDate']);
    const stored = await ctx.prisma.term.findUniqueOrThrow({ where: { id: term.id } });
    expect(stored.startDate.toISOString().slice(0, 10)).toBe('2026-08-01');
  });

  it('applies the same rule to years', async () => {
    const res = await admin
      .post('/api/admin/years')
      .send({ ...YEAR, endDate: '2026-07-31' })
      .expect(400);
    expect(fieldsOf(res.body)).toEqual(['endDate']);
  });

  it('names the field of a malformed date', async () => {
    const res = await admin
      .post('/api/admin/years')
      .send({ ...YEAR, startDate: '01/08/2026' })
      .expect(400);
    expect(fieldsOf(res.body)).toEqual(['startDate']);
  });
});

describe('US-12 · editing and removing', () => {
  it('updates a term, including closing it', async () => {
    const term = await createTerm((await createYear()).id);
    const res = await admin
      .patch(`/api/admin/terms/${term.id}`)
      .send({ name: 'Học kì I', status: 'da_ket_thuc' })
      .expect(200);
    expect(termSchema.parse(res.body)).toMatchObject({ name: 'Học kì I', status: 'da_ket_thuc' });
  });

  it('updates a year and a subject', async () => {
    const year = await createYear();
    const renamed = await admin
      .patch(`/api/admin/years/${year.id}`)
      .send({ name: '2026-2027' })
      .expect(200);
    expect(renamed.body).toMatchObject({ name: '2026-2027', startDate: '2026-08-01' });

    const subject = (await admin.post('/api/admin/subjects').send(SUBJECT).expect(201)).body;
    const res = await admin
      .patch(`/api/admin/subjects/${subject.id}`)
      .send({ name: 'Nhập môn công nghệ phần mềm' })
      .expect(200);
    expect(res.body).toEqual({ ...subject, name: 'Nhập môn công nghệ phần mềm' });
  });

  it('refuses duplicates with a message on the field', async () => {
    const year = await createYear();
    const sameYear = await admin.post('/api/admin/years').send(YEAR).expect(409);
    expect(sameYear.body.error).toMatchObject({ code: 'CONFLICT', details: [{ path: 'name' }] });

    await createTerm(year.id);
    const sameTerm = await admin
      .post('/api/admin/terms')
      .send({ academicYearId: year.id, ...TERM })
      .expect(409);
    expect(fieldsOf(sameTerm.body)).toEqual(['name']);

    await admin.post('/api/admin/subjects').send(SUBJECT).expect(201);
    const sameCode = await admin
      .post('/api/admin/subjects')
      .send({ code: 'cnpm', name: 'Khác' })
      .expect(409);
    expect(fieldsOf(sameCode.body)).toEqual(['code']);
  });

  it('refuses a term in a year that does not exist', async () => {
    const res = await admin
      .post('/api/admin/terms')
      .send({ academicYearId: 'khong-co', ...TERM })
      .expect(400);
    expect(fieldsOf(res.body)).toEqual(['academicYearId']);
  });

  it('removes what nothing uses yet', async () => {
    const year = await createYear();
    const term = await createTerm(year.id);
    const subject = (await admin.post('/api/admin/subjects').send(SUBJECT).expect(201)).body;

    await admin.delete(`/api/admin/terms/${term.id}`).expect(204);
    await admin.delete(`/api/admin/years/${year.id}`).expect(204);
    await admin.delete(`/api/admin/subjects/${subject.id}`).expect(204);
    expect(await ctx.prisma.academicYear.count()).toBe(0);
    expect(await ctx.prisma.subject.count()).toBe(0);
  });

  it('keeps a year that still has terms and a subject that has classes', async () => {
    const year = await createYear();
    const term = await createTerm(year.id);
    const subject = (await admin.post('/api/admin/subjects').send(SUBJECT).expect(201)).body;
    const teacherId = (
      await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'gv@example.com' } })
    ).id;
    await ctx.prisma.classroom.create({
      data: {
        termId: term.id,
        subjectId: subject.id,
        teacherId,
        name: 'Nhóm 01',
        joinCode: 'ABC123',
      },
    });

    const res = await admin.delete(`/api/admin/years/${year.id}`).expect(409);
    expect(res.body.error.message).toBe('Năm học này còn kì học, hãy xóa các kì học trước.');
    await admin.delete(`/api/admin/terms/${term.id}`).expect(409);
    await admin.delete(`/api/admin/subjects/${subject.id}`).expect(409);
    expect(await ctx.prisma.term.count()).toBe(1);
    expect(await ctx.prisma.subject.count()).toBe(1);
  });

  it('answers 404 for something that does not exist', async () => {
    for (const kind of ['years', 'terms', 'subjects']) {
      const res = await admin.patch(`/api/admin/${kind}/khong-co`).send({ name: 'X' }).expect(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
      await admin.delete(`/api/admin/${kind}/khong-co`).expect(404);
    }
  });
});

describe('US-12 · a term lies inside its year', () => {
  it('refuses a term that starts before or ends after its year', async () => {
    const year = await createYear();
    const early = await admin
      .post('/api/admin/terms')
      .send({ academicYearId: year.id, ...TERM, startDate: '2026-07-31' })
      .expect(400);
    expect(early.body.error.details).toEqual([
      { path: 'startDate', message: TERM_OUTSIDE_YEAR_MESSAGE },
    ]);
    const late = await admin
      .post('/api/admin/terms')
      .send({ academicYearId: year.id, ...TERM, endDate: '2027-08-01' })
      .expect(400);
    expect(fieldsOf(late.body)).toEqual(['endDate']);
    expect(await ctx.prisma.term.count()).toBe(0);
  });

  it('accepts a term that fills the whole year', async () => {
    const year = await createYear();
    await createTerm(year.id, { name: 'Cả năm', startDate: YEAR.startDate, endDate: YEAR.endDate });
  });

  it('checks a term that is moved out of its year', async () => {
    const term = await createTerm((await createYear()).id);
    const res = await admin
      .patch(`/api/admin/terms/${term.id}`)
      .send({ endDate: '2027-08-15' })
      .expect(400);
    expect(fieldsOf(res.body)).toEqual(['endDate']);
  });

  it('refuses to shrink a year so that one of its terms falls outside', async () => {
    const year = await createYear();
    await createTerm(year.id);
    const res = await admin
      .patch(`/api/admin/years/${year.id}`)
      .send({ startDate: '2026-08-02' })
      .expect(400);
    expect(res.body.error.details).toEqual([
      { path: 'startDate', message: YEAR_TOO_SHORT_MESSAGE },
    ]);
    const shorter = await admin
      .patch(`/api/admin/years/${year.id}`)
      .send({ endDate: '2027-01-16' })
      .expect(400);
    expect(fieldsOf(shorter.body)).toEqual(['endDate']);
    // Shrinking around the terms is fine.
    await admin.patch(`/api/admin/years/${year.id}`).send({ endDate: '2027-01-17' }).expect(200);
  });
});

describe('US-12 · a finished term stays finished', () => {
  it('refuses to reopen a finished term', async () => {
    const term = await createTerm((await createYear()).id);
    await admin.patch(`/api/admin/terms/${term.id}`).send({ status: 'da_ket_thuc' }).expect(200);

    const res = await admin
      .patch(`/api/admin/terms/${term.id}`)
      .send({ status: 'dang_hoc' })
      .expect(400);
    expect(res.body.error.details).toEqual([{ path: 'status', message: TERM_REOPEN_MESSAGE }]);
    expect((await ctx.prisma.term.findUniqueOrThrow({ where: { id: term.id } })).status).toBe(
      'da_ket_thuc',
    );
  });

  it('still lets the administrator correct the name of a finished term', async () => {
    const term = await createTerm((await createYear()).id);
    await admin.patch(`/api/admin/terms/${term.id}`).send({ status: 'da_ket_thuc' }).expect(200);
    await admin
      .patch(`/api/admin/terms/${term.id}`)
      .send({ name: 'Học kì I', status: 'da_ket_thuc' })
      .expect(200);
  });
});

// Calls the service directly until there is an endpoint that adds to a term; US-14 adds the
// route-level test (creating a class in a finished term answers 409 TERM_CLOSED).
describe('US-13 · nothing new goes into a finished term', () => {
  it('lets other modules check that a term is still open', async () => {
    const term = await createTerm((await createYear()).id);
    await expect(ctx.container.academic.assertTermOpen(term.id)).resolves.toBeUndefined();

    await admin.patch(`/api/admin/terms/${term.id}`).send({ status: 'da_ket_thuc' }).expect(200);
    await expect(ctx.container.academic.assertTermOpen(term.id)).rejects.toMatchObject({
      status: 409,
      code: 'TERM_CLOSED',
      message: 'Kì học này đã kết thúc: chỉ xem được, không tạo lớp hay giao bài mới.',
    });
    // Reading stays possible.
    expect((await teacher.get('/api/terms').expect(200)).body[0].status).toBe('da_ket_thuc');
  });

  it('answers 404 for a term that does not exist', async () => {
    await expect(ctx.container.academic.assertTermOpen('khong-co')).rejects.toMatchObject({
      status: 404,
    });
  });
});
