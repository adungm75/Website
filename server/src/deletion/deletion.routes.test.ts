import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, startAttempt, type ExamFixture } from '../../test/exam-fixture';
import { signUpVerified, type Browser } from '../../test/http';
import { tinyJpeg } from '../../test/jpeg-fixture';
import { createApp } from '../app';

const ADMIN_EMAIL = 'admin@demo.local';
const ctx = createTestContext({ ADMIN_EMAIL });
const app = createApp(ctx.container);
let fx: ExamFixture;
let admin: Browser;
let adminId: string;
let teacherId: string;
let sessionId: string;
let attemptId: string;

const idOf = async (email: string) =>
  (await ctx.prisma.user.findUniqueOrThrow({ where: { email } })).id;
const counts = async () => ({
  classes: await ctx.prisma.classroom.count(),
  exams: await ctx.prisma.exam.count(),
  sessions: await ctx.prisma.examSession.count(),
  attempts: await ctx.prisma.attempt.count(),
  answers: await ctx.prisma.answer.count(),
  violations: await ctx.prisma.violation.count(),
  photos: ctx.photos.files.size,
});
const NOTHING_TAKEN = { sessions: 0, attempts: 0, answers: 0, violations: 0, photos: 0 };

/** An open session with an attempt in progress that has an answer, a violation and a photo. */
beforeEach(async () => {
  await ctx.reset();
  admin = await signUpVerified(app, ctx, { email: ADMIN_EMAIL, name: 'Quản Trị Viên' });
  fx = await examFixture(app, ctx);
  adminId = await idOf(ADMIN_EMAIL);
  teacherId = await idOf('tuan@example.com');
  sessionId = (await openSession(ctx, fx)).id;
  attemptId = await startAttempt(fx, sessionId);
  await ctx.prisma.answer.create({
    data: {
      attemptId,
      questionId: fx.questionIds[0]!,
      response: { choice: 'b' },
      savedAt: ctx.clock.now(),
    },
  });
  const violationId = await ctx.container.proctoring.accept(
    { id: fx.learnerId, role: 'nguoi_hoc' },
    { attemptId, type: '01', at: ctx.clock.now().toISOString() },
  );
  await fx.learner
    .post(`/api/attempts/${attemptId}/violations/${violationId}/evidence`)
    .set('Content-Type', 'image/jpeg')
    .send(tinyJpeg(320, 240))
    .expect(204);
  expect(await counts()).toEqual({
    classes: 1,
    exams: 1,
    sessions: 1,
    attempts: 1,
    answers: 1,
    violations: 1,
    photos: 1,
  });
});
afterAll(() => ctx.close());

const auditOf = (action: string) => ctx.prisma.auditLog.findFirst({ where: { action } });

describe('an administrator deletes what has been used', () => {
  it('deletes a running session with its attempts and photos', async () => {
    await admin.delete(`/api/sessions/${sessionId}`).expect(204);
    expect(await counts()).toEqual({ classes: 1, exams: 1, ...NOTHING_TAKEN });
    expect(await auditOf('session.delete')).toMatchObject({
      actorId: adminId,
      entityId: sessionId,
      details: { title: 'Giữa kì', classroom: 'Nhóm 01', attempts: 1 },
    });
    // The learner's page is told the attempt is gone, not that the server failed.
    await fx.learner.get(`/api/attempts/${attemptId}`).expect(404);
    await admin.delete(`/api/sessions/${sessionId}`).expect(404);
  });

  it('deletes a class with its sessions, keeping the exam and the accounts', async () => {
    await admin.delete(`/api/classes/${fx.classId}`).expect(204);
    expect(await counts()).toEqual({ classes: 0, exams: 1, ...NOTHING_TAKEN });
    expect(await ctx.prisma.user.count({ where: { id: fx.learnerId } })).toBe(1);
    expect(await auditOf('class.delete')).toMatchObject({
      details: { name: 'Nhóm 01', sessions: 1, attempts: 1 },
    });
  });

  it('deletes a class of a term that has ended', async () => {
    await ctx.prisma.term.updateMany({ data: { status: 'da_ket_thuc' } });
    await admin.delete(`/api/classes/${fx.classId}`).expect(204);
  });

  it('deletes an exam with its sessions, keeping the class and the question bank', async () => {
    await admin.delete(`/api/exams/${fx.examId}`).expect(204);
    expect(await counts()).toEqual({ classes: 1, exams: 0, ...NOTHING_TAKEN });
    expect(await ctx.prisma.question.count({ where: { deletedAt: null } })).toBe(4);
    expect(await auditOf('exam.delete')).toMatchObject({ details: { sessions: 1 } });
  });

  it('leaves the other sessions of the class alone', async () => {
    const other = await openSession(ctx, fx);
    await admin.delete(`/api/sessions/${sessionId}`).expect(204);
    expect(await ctx.prisma.examSession.findMany({ select: { id: true } })).toEqual([
      { id: other.id },
    ]);
  });
});

describe('DELETE /api/admin/users/:id', () => {
  it('deletes a learner with their attempts, photos and sign-in', async () => {
    await admin.delete(`/api/admin/users/${fx.learnerId}`).expect(204);
    expect(await counts()).toEqual({ classes: 1, exams: 1, ...NOTHING_TAKEN, sessions: 1 });
    expect(await ctx.prisma.classroomMember.count()).toBe(0);
    await fx.learner.get('/api/me').expect(401);
    expect(await auditOf('user.delete')).toMatchObject({
      entityId: fx.learnerId,
      details: { name: 'Nguyễn Văn An', role: 'nguoi_hoc', attempts: 1 },
    });
  });

  it('hands what a teacher made to the administrator and keeps the results', async () => {
    const before = await counts();
    await admin.delete(`/api/admin/users/${teacherId}`).expect(204);
    expect(await counts()).toEqual(before);
    expect(await ctx.prisma.classroom.findFirst()).toMatchObject({ teacherId: adminId });
    for (const table of [ctx.prisma.exam, ctx.prisma.examSession, ctx.prisma.question]) {
      const rows = await (table as typeof ctx.prisma.exam).findMany({
        select: { createdById: true },
      });
      expect(rows.every((row) => row.createdById === adminId)).toBe(true);
    }
    await fx.teacher.get('/api/me').expect(401);
    await admin.get(`/api/sessions/${sessionId}/results`).expect(200);
  });

  it('refuses an administrator, oneself included, and an unknown account', async () => {
    await admin.delete(`/api/admin/users/${adminId}`).expect(403);
    await admin.delete('/api/admin/users/nope').expect(404);
    expect(await ctx.prisma.user.count({ where: { id: adminId } })).toBe(1);
  });
});

describe('everyone else', () => {
  it('teachers cannot delete used classes and exams, sessions or accounts', async () => {
    const before = await counts();
    for (const path of [`/api/classes/${fx.classId}`, `/api/exams/${fx.examId}`]) {
      expect((await fx.teacher.delete(path).expect(409)).body.error.message).toContain(
        'chỉ quản trị viên xóa được',
      );
    }
    await fx.teacher.delete(`/api/sessions/${sessionId}`).expect(403);
    await fx.teacher.delete(`/api/admin/users/${fx.learnerId}`).expect(403);
    await fx.learner.delete(`/api/classes/${fx.classId}`).expect(403);
    expect(await counts()).toEqual(before);
  });
});
