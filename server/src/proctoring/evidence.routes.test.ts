import { attemptViolationsSchema, evidenceLinkSchema, monitorViolationsSchema } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, startAttempt, type ExamFixture } from '../../test/exam-fixture';
import { browser, signUpVerified, type Browser } from '../../test/http';
import { tinyJpeg } from '../../test/jpeg-fixture';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);
let fx: ExamFixture;
let attemptId: string;
let violationId: string;

const learner = () => ({ id: fx.learnerId, role: 'nguoi_hoc' as const });
const report = (type: string) =>
  ctx.container.proctoring.accept(learner(), {
    attemptId,
    type,
    at: ctx.clock.now().toISOString(),
  });
const upload = (bytes: Buffer, vid = violationId, as: Browser = fx.learner) =>
  as
    .post(`/api/attempts/${attemptId}/violations/${vid}/evidence`)
    .set('Content-Type', 'image/jpeg')
    .send(bytes);
const linkOf = async (as: Browser = fx.learner) =>
  evidenceLinkSchema.parse((await as.get(`/api/evidence/${violationId}`).expect(200)).body);
/** Reads an image response as bytes. */
const asBytes = (res: { body: unknown }) => Buffer.from(res.body as Buffer);

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
  const session = await openSession(ctx, fx);
  attemptId = await startAttempt(fx, session.id);
  violationId = (await report('01'))!;
});
afterAll(() => ctx.close());

describe('the event acknowledgement names the violation (US-39)', () => {
  it('gives the violation an event went into, the same one for an event merged into it', async () => {
    expect(violationId).toEqual(expect.any(String));
    expect(await report('04')).toBe(violationId);
  });
});

describe('POST /api/attempts/:id/violations/:vid/evidence (US-39 criterion 1)', () => {
  it('keeps a JPEG of at most 640 px and 100 KB for the violation', async () => {
    const photo = tinyJpeg(640, 480);
    await upload(photo).expect(204);
    const row = await ctx.prisma.violation.findUniqueOrThrow({ where: { id: violationId } });
    expect(row.evidencePath).toBe(`${attemptId}/${violationId}.jpg`);
    expect(ctx.photos.files.get(row.evidencePath!)).toEqual(photo);
    const list = attemptViolationsSchema.parse(
      (await fx.learner.get(`/api/attempts/${attemptId}/violations`).expect(200)).body,
    );
    expect(list.violations[0]).toMatchObject({ id: violationId, hasEvidence: true });
  });

  it('refuses what is not a JPEG, a larger image and a heavier file', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000', 'hex');
    expect((await upload(png).expect(400)).body.error.code).toBe('INVALID_IMAGE');
    expect((await upload(tinyJpeg(641, 480)).expect(400)).body.error.message).toBe(
      'Ảnh bằng chứng tối đa 640 px mỗi chiều.',
    );
    const heavy = Buffer.concat([tinyJpeg(320, 240), Buffer.alloc(100 * 1024)]);
    expect((await upload(heavy).expect(413)).body.error.message).toBe(
      'Ảnh bằng chứng tối đa 100 KB.',
    );
    expect(ctx.photos.files.size).toBe(0);
  });

  it('keeps only the first photo of a violation', async () => {
    await upload(tinyJpeg(320, 240)).expect(204);
    expect((await upload(tinyJpeg(640, 480)).expect(409)).body.error.code).toBe('EVIDENCE_EXISTS');
  });

  it('refuses a photo more than 2 minutes after the violation', async () => {
    ctx.clock.advance(121_000);
    expect((await upload(tinyJpeg(320, 240)).expect(409)).body.error.code).toBe('EVIDENCE_LATE');
  });

  it('takes the photo of the violation that stopped the attempt', async () => {
    await ctx.prisma.attempt.update({ where: { id: attemptId }, data: { status: 'bi_dung' } });
    await upload(tinyJpeg(320, 240)).expect(204);
  });

  it('refuses another learner, a teacher, and a violation of another attempt', async () => {
    await upload(tinyJpeg(320, 240), violationId, fx.other).expect(403);
    await upload(tinyJpeg(320, 240), violationId, fx.teacher).expect(403);
    await upload(tinyJpeg(320, 240), 'nope').expect(404);
  });
});

describe('GET /api/evidence/:vid (US-39 criteria 2 to 4)', () => {
  beforeEach(async () => {
    await upload(tinyJpeg(320, 240)).expect(204);
  });

  it('gives the learner a link to their own photo, valid 10 minutes', async () => {
    const link = await linkOf();
    expect(link.expiresAt).toBe(new Date(ctx.clock.now().getTime() + 600_000).toISOString());
    const image = await browser(app).get(link.url).buffer(true).expect(200);
    expect(image.headers['content-type']).toBe('image/jpeg');
    expect(image.headers['cache-control']).toBe('private, max-age=600');
    expect(asBytes(image)).toEqual(tinyJpeg(320, 240));
  });

  it('gives the teacher of the class a link too, and marks the photo in the log', async () => {
    await linkOf(fx.teacher);
    const log = monitorViolationsSchema.parse(
      (await fx.teacher.get(`/api/monitor/attempts/${attemptId}/violations`).expect(200)).body,
    );
    expect(log.violations[0]).toMatchObject({ id: violationId, hasEvidence: true });
  });

  it('refuses another learner and a teacher who does not teach the class (criterion 3)', async () => {
    await fx.other.get(`/api/evidence/${violationId}`).expect(403);
    const stranger = await signUpVerified(app, ctx, {
      email: 'khac@example.com',
      name: 'Người dạy khác',
    });
    await ctx.prisma.user.update({
      where: { email: 'khac@example.com' },
      data: { role: 'nguoi_day' },
    });
    await stranger.get(`/api/evidence/${violationId}`).expect(403);
    await browser(app).get(`/api/evidence/${violationId}`).expect(401);
  });

  it('stops working after 10 minutes, and refuses a changed link (criterion 4)', async () => {
    const link = await linkOf();
    ctx.clock.advance(599_000);
    await browser(app).get(link.url).expect(200);
    ctx.clock.advance(1_000);
    expect((await browser(app).get(link.url).expect(403)).body.error.code).toBe('LINK_EXPIRED');
    const fresh = await linkOf();
    // One character of the signature changed, whatever it was.
    const forged = fresh.url.replace(/sig=(.)/, (_all, first: string) =>
      first === 'x' ? 'sig=y' : 'sig=x',
    );
    await browser(app).get(forged).expect(403);
    await browser(app)
      .get(fresh.url.replace(/exp=\d+/, 'exp=99999999999999'))
      .expect(403);
  });

  it('says when a violation has no photo', async () => {
    ctx.clock.advance(10_000);
    const other = await report('04');
    expect(other).not.toBe(violationId);
    await fx.learner.get(`/api/evidence/${other}`).expect(404);
  });
});

describe('photos are deleted once the term has ended (US-42 criterion 1)', () => {
  beforeEach(async () => {
    await upload(tinyJpeg(320, 240)).expect(204);
  });

  const termOf = async () => {
    const attempt = await ctx.prisma.attempt.findUniqueOrThrow({
      where: { id: attemptId },
      include: { examSession: { include: { classroom: true } } },
    });
    return attempt.examSession.classroom.termId;
  };

  it('leaves the photos of a term in progress', async () => {
    expect(await ctx.container.evidence.deleteOfEndedTerms(() => undefined)).toBe(0);
    expect(ctx.photos.files.size).toBe(1);
  });

  it('deletes the file and its path, keeping the violation and the attempt', async () => {
    await ctx.prisma.term.update({
      where: { id: await termOf() },
      data: { status: 'da_ket_thuc' },
    });
    expect(await ctx.container.evidence.deleteOfEndedTerms(() => undefined)).toBe(1);
    expect(ctx.photos.files.size).toBe(0);
    const violation = await ctx.prisma.violation.findUniqueOrThrow({ where: { id: violationId } });
    expect(violation).toMatchObject({ evidencePath: null, type: '01' });
    expect(await ctx.prisma.attempt.findUnique({ where: { id: attemptId } })).not.toBeNull();
    // Nothing left to do the next time.
    expect(await ctx.container.evidence.deleteOfEndedTerms(() => undefined)).toBe(0);
    await fx.learner.get(`/api/evidence/${violationId}`).expect(404);
  });

  const endTerm = async () =>
    ctx.prisma.term.update({ where: { id: await termOf() }, data: { status: 'da_ket_thuc' } });

  it('is a job of the background loop', async () => {
    await endTerm();
    // A new day for the loop, whatever ran before in this file.
    ctx.clock.advance(86_400_000);
    await ctx.container.scheduler.tick();
    expect(ctx.photos.files.size).toBe(0);
  });

  it('tries a photo that fails once per run, and goes on with the others', async () => {
    await endTerm();
    const remove = vi.spyOn(ctx.photos, 'remove').mockRejectedValue(new Error('disk'));
    const failed: string[] = [];
    expect(await ctx.container.evidence.deleteOfEndedTerms((id) => failed.push(id))).toBe(0);
    expect(failed).toEqual([violationId]);
    expect(remove).toHaveBeenCalledTimes(1);
    remove.mockRestore();
  });
});
