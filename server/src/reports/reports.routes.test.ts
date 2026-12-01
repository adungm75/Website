import type { SessionResults, TermReport } from '@app/shared';
import ExcelJS from 'exceljs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { signUpVerified } from '../../test/http';
import { examFixture, openSession, startAttempt, type ExamFixture } from '../../test/exam-fixture';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);
let fx: ExamFixture;

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
});
afterAll(() => ctx.close());

/** A session where the learner got the first question (1 of 6.5 points) and one violation. */
async function sessionWithAttempt() {
  const session = await openSession(ctx, fx);
  const attemptId = await startAttempt(fx, session.id);
  await fx.learner
    .post(`/api/attempts/${attemptId}/submit`)
    .send({
      method: 'nguoi_hoc',
      answers: [
        {
          questionId: fx.questionIds[0],
          response: { choice: 'b' },
          savedAt: ctx.clock.now().toISOString(),
        },
      ],
    })
    .expect(200);
  await ctx.prisma.violation.createMany({
    data: [
      { attemptId, type: '04', counted: true, level: 1, occurredAt: ctx.clock.now() },
      {
        attemptId,
        type: '01',
        counted: true,
        level: 2,
        occurredAt: ctx.clock.now(),
        handling: 'da_go',
      },
    ],
  });
  await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { violationCount: 1 } });
  return { session, attemptId };
}

describe('US-50 criterion 1 · results of a session', () => {
  it('gives the score table, the rate of each question and the violation report', async () => {
    const { session, attemptId } = await sessionWithAttempt();
    const res = await fx.teacher.get(`/api/sessions/${session.id}/results`).expect(200);
    const results = res.body as SessionResults;

    expect(results.session).toMatchObject({ id: session.id, examTitle: 'Giữa kì' });
    expect(results.rows).toHaveLength(1);
    expect(results.rows[0]).toMatchObject({
      learner: { id: fx.learnerId, name: 'Nguyễn Văn An' },
      attemptId,
      status: 'da_nop',
      score: 1,
      maxScore: 6.5,
      scale10: 1.54,
      submitMethod: 'nguoi_hoc',
      violationCount: 1,
    });
    expect(results.summary).toEqual({
      members: 1,
      submitted: 1,
      average10: 1.54,
      highest10: 1.54,
      lowest10: 1.54,
    });
    expect(results.questions.map((q) => [q.position, q.stem, q.answered, q.correctRate])).toEqual([
      [1, 'Một đáp án', 1, 1],
      [2, 'Nhiều đáp án', 0, 0],
      [3, 'Sắp xếp', 0, 0],
      [4, 'Nối cặp', 0, 0],
    ]);
    expect(results.violations).toEqual({
      counted: 1,
      dismissed: 1,
      stopped: 0,
      byType: [{ type: '04', count: 1 }],
    });
  });

  it('lists a member who has not started as "chua_lam"', async () => {
    const session = await openSession(ctx, fx);
    const results = (await fx.teacher.get(`/api/sessions/${session.id}/results`).expect(200))
      .body as SessionResults;
    expect(results.rows.map((row) => row.status)).toEqual(['chua_lam']);
    expect(results.summary.average10).toBeNull();
  });

  it('is closed to a teacher of another class, in every form', async () => {
    const { session } = await sessionWithAttempt();
    const stranger = await signUpVerified(app, ctx, { email: 'ha@example.com', name: 'Lê Hà' });
    await ctx.prisma.user.update({
      where: { email: 'ha@example.com' },
      data: { role: 'nguoi_day' },
    });
    expect([403, 404]).toContain(
      (await stranger.get(`/api/sessions/${session.id}/results`)).status,
    );
    expect([403, 404]).toContain(
      (await stranger.get(`/api/sessions/${session.id}/results.xlsx`)).status,
    );
    const report = (
      await stranger
        .get(`/api/reports?termId=${session.classroom.termId}&classId=${fx.classId}`)
        .expect(200)
    ).body as TermReport;
    expect(report.sessions).toEqual([]);
    expect(report.summary.submitted).toBe(0);
  });

  it('is for the staff only', async () => {
    const session = await openSession(ctx, fx);
    await fx.learner.get(`/api/sessions/${session.id}/results`).expect(403);
    await fx.learner.get(`/api/sessions/${session.id}/results.xlsx`).expect(403);
    await fx.teacher.get('/api/sessions/none/results').expect(404);
  });
});

describe('US-50 criterion 2 · Excel export', () => {
  it('gives an .xlsx with the score, scale of 10, time and way of submitting, violations', async () => {
    const { session } = await sessionWithAttempt();
    const res = await fx.teacher
      .get(`/api/sessions/${session.id}/results.xlsx`)
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain('ket-qua-giua-ki-nhom-01.xlsx');

    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.body as ArrayBuffer);
    const sheet = book.getWorksheet('Bảng điểm')!;
    expect(sheet.getRow(4).values).toEqual([
      undefined,
      'STT',
      'Mã sinh viên',
      'Họ tên',
      'Trạng thái',
      'Lần làm',
      'Điểm',
      'Điểm tối đa',
      'Thang 10',
      'Giờ nộp',
      'Cách nộp',
      'Số vi phạm',
    ]);
    const row = sheet.getRow(5);
    expect(row.getCell(3).value).toBe('Nguyễn Văn An');
    expect(row.getCell(4).value).toBe('Đã nộp');
    expect(row.getCell(6).value).toBe(1);
    expect(row.getCell(8).value).toBe(1.54);
    // A real date, at the school's wall time (UTC+7), so the column sorts as dates.
    const submitted = row.getCell(9).value as Date;
    expect(submitted).toBeInstanceOf(Date);
    const minute = Math.floor(ctx.clock.now().getTime() / 60_000) * 60_000;
    expect(submitted.getTime() - minute).toBe(7 * 3_600_000);
    expect(sheet.getRow(4).getCell(2).value).toBe('Mã sinh viên');
    expect(row.getCell(10).value).toBe('Người học nộp');
    expect(row.getCell(11).value).toBe(1);
    expect(book.getWorksheet('Từng câu')!.getRow(2).getCell(6).value).toBe(100);
  });
});

describe('US-50 criterion 3 · report by term and class', () => {
  it('sums up the sessions of the term, or of one class', async () => {
    const { session } = await sessionWithAttempt();
    const termId = session.classroom.termId;
    const report = (await fx.teacher.get(`/api/reports?termId=${termId}`).expect(200))
      .body as TermReport;
    expect(report.sessions).toHaveLength(1);
    expect(report.sessions[0]).toMatchObject({
      id: session.id,
      classroom: { id: fx.classId, name: 'Nhóm 01' },
      summary: { members: 1, submitted: 1, average10: 1.54 },
      violations: 1,
    });
    expect(report.summary).toEqual({
      sessions: 1,
      submitted: 1,
      average10: 1.54,
      highest10: 1.54,
      lowest10: 1.54,
      violations: 1,
    });

    const other = (
      await fx.teacher.get(`/api/reports?termId=${termId}&classId=another`).expect(200)
    ).body as TermReport;
    expect(other.sessions).toEqual([]);
    expect(other.summary.average10).toBeNull();
  });

  it('leaves out cancelled sessions and needs a term', async () => {
    const session = await openSession(ctx, fx);
    await fx.teacher.post(`/api/sessions/${session.id}/cancel`).expect(200);
    const report = (
      await fx.teacher.get(`/api/reports?termId=${session.classroom.termId}`).expect(200)
    ).body as TermReport;
    expect(report.sessions).toEqual([]);
    await fx.teacher.get('/api/reports').expect(400);
    await fx.learner.get(`/api/reports?termId=${session.classroom.termId}`).expect(403);
  });
});
