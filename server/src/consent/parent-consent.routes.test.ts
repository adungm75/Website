import { consentStatusSchema, dayIn, parentLinkSchema, prepareSchema } from '@app/shared';
import { createHash } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, type ExamFixture } from '../../test/exam-fixture';
import { browser } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);
let fx: ExamFixture;
let sessionId: string;

/** A birth date `years` years before today at the school, moved by `days`. */
function born(years: number, days = 0): string {
  const [y, m, d] = dayIn('Asia/Ho_Chi_Minh', ctx.clock.now()).split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const date = new Date(Date.UTC(y - years, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}
/** Turns 16 tomorrow; turned 16 today; a 14-year-old. */
const UNDER_16 = () => born(16, 1);
const TURNED_16 = () => born(16);
const YOUNG = () => born(14);

const setBirthDate = (day: string | null) =>
  ctx.prisma.user.update({
    where: { id: fx.learnerId },
    data: { birthDate: day ? new Date(`${day}T00:00:00Z`) : null },
  });
const status = async () =>
  consentStatusSchema.parse((await fx.learner.get('/api/me/consent').expect(200)).body);
const prepare = async () =>
  prepareSchema.parse(
    (await fx.learner.get(`/api/sessions/${sessionId}/prepare`).expect(200)).body,
  );
const askParent = (email = 'me.an@example.com') =>
  fx.learner.post('/api/me/consent/parent').send({ email });
/** The token of the last link mailed to a parent. */
const mailedToken = () => {
  const text = ctx.mail.at(-1)!.text;
  return /\/dong-y\/([A-Za-z0-9_-]+)/.exec(text)![1]!;
};
const publicClient = () => browser(app);

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
  sessionId = (await openSession(ctx, fx)).id;
});
afterAll(() => ctx.close());

describe('who needs a parent (US-41 criterion 1)', () => {
  it('a learner under 16 on the day of the exam; not one who turned 16, nor one without a birth date', async () => {
    await setBirthDate(UNDER_16());
    expect((await status()).parent.state).toBe('chua_gui');
    expect((await prepare()).consent).toMatchObject({ parentNeeded: true, cameraAllowed: false });

    await setBirthDate(TURNED_16());
    expect((await status()).parent.state).toBe('khong_can');
    expect((await prepare()).consent).toMatchObject({ parentNeeded: false, cameraAllowed: true });

    await setBirthDate(null);
    expect((await status()).parent.state).toBe('khong_can');
  });
});

describe('POST /api/me/consent/parent (criterion 1)', () => {
  beforeEach(() => setBirthDate(YOUNG()));

  it('mails the parent a link valid 7 days, and keeps only its hash', async () => {
    await askParent().expect(200);
    const mail = ctx.mail.at(-1)!;
    expect(mail.to).toBe('me.an@example.com');
    expect(mail.subject).toContain('Nguyễn Văn An');
    expect(mail.text).toContain('http://localhost:5173/dong-y/');
    const token = mailedToken();
    const row = await ctx.prisma.consent.findFirstOrThrow({ where: { grantedBy: 'phu_huynh' } });
    expect(row.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.tokenExpiresAt).toEqual(new Date(ctx.clock.now().getTime() + 7 * 86_400_000));
    expect(row.method).toBe('email');
    expect((await status()).parent).toMatchObject({ state: 'cho', email: 'me.an@example.com' });
  });

  it('a new request replaces the waiting one, at most once a minute', async () => {
    await askParent().expect(200);
    const first = mailedToken();
    expect((await askParent('bo.an@example.com').expect(429)).body.error.code).toBe(
      'TOO_MANY_REQUESTS',
    );
    ctx.clock.advance(61_000);
    await askParent('bo.an@example.com').expect(200);
    expect(await ctx.prisma.consent.count({ where: { grantedBy: 'phu_huynh' } })).toBe(1);
    const old = await publicClient().post('/api/parent-consent/view').send({ token: first });
    expect(parentLinkSchema.parse(old.body).state).toBe('het_han');
  });

  it('is refused when not needed, before the learner agreed themselves, or with a bad address', async () => {
    await askParent('khong-phai-email').expect(400);
    await fx.learner.post('/api/me/consent/withdraw').expect(200);
    await ctx.prisma.consent.deleteMany({ where: { learnerId: fx.learnerId } });
    expect((await askParent().expect(409)).body.error.code).toBe('CONSENT_REQUIRED');
    await setBirthDate(TURNED_16());
    await fx.learner
      .post('/api/me/consent')
      .send({ version: (await status()).version })
      .expect(200);
    expect((await askParent().expect(409)).body.error.code).toBe('PARENT_NOT_NEEDED');
  });
});

describe('no flood of e-mails (review of US-41)', () => {
  beforeEach(() => setBirthDate(YOUNG()));

  it('refuses a new request once a parent agreed', async () => {
    await askParent().expect(200);
    await publicClient()
      .post('/api/parent-consent/agree')
      .send({ token: mailedToken(), name: 'Nguyễn Thị Mai', relationship: 'Mẹ' })
      .expect(200);
    ctx.clock.advance(61_000);
    const sent = ctx.mail.length;
    expect((await askParent('khac@example.com').expect(409)).body.error.code).toBe(
      'PARENT_ALREADY_AGREED',
    );
    expect(ctx.mail).toHaveLength(sent);
  });

  it('refuses the learner’s own address', async () => {
    const res = await askParent('an@example.com').expect(400);
    expect(res.body.error.details[0].message).toBe(
      'Đây là email của bạn. Hãy nhập email của phụ huynh.',
    );
  });

  it('two requests at once send one e-mail', async () => {
    const sent = ctx.mail.length;
    const results = await Promise.all([askParent(), askParent('bo.an@example.com')]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 429]);
    expect(ctx.mail).toHaveLength(sent + 1);
    expect(await ctx.prisma.consent.count({ where: { grantedBy: 'phu_huynh' } })).toBe(1);
  });

  it('a parent’s consent to an older text does not hide a new request', async () => {
    await ctx.prisma.consent.create({
      data: {
        learnerId: fx.learnerId,
        grantedBy: 'phu_huynh',
        method: 'email',
        granterName: 'Mai',
        relationship: 'Mẹ',
        grantedAt: ctx.clock.now(),
        contentVersion: '2020-01-01',
      },
    });
    expect((await status()).parent.state).toBe('chua_gui');
    await askParent().expect(200);
    expect((await status()).parent).toMatchObject({ state: 'cho', email: 'me.an@example.com' });
    await askParent().expect(429);
  });
});

describe('the parent agrees through the link (criterion 2)', () => {
  beforeEach(async () => {
    await setBirthDate(YOUNG());
    await askParent().expect(200);
  });

  it('shows the learner’s name, and records the parent’s consent by e-mail', async () => {
    const token = mailedToken();
    const view = parentLinkSchema.parse(
      (await publicClient().post('/api/parent-consent/view').send({ token }).expect(200)).body,
    );
    expect(view).toEqual({
      state: 'cho',
      learnerName: 'Nguyễn Văn An',
      expiresAt: new Date(ctx.clock.now().getTime() + 7 * 86_400_000).toISOString(),
    });
    ctx.clock.advance(3_600_000);
    await publicClient()
      .post('/api/parent-consent/agree')
      .send({ token, name: 'Nguyễn Thị Mai', relationship: 'Mẹ' })
      .expect(200);
    const row = await ctx.prisma.consent.findFirstOrThrow({ where: { grantedBy: 'phu_huynh' } });
    expect(row).toMatchObject({
      granterName: 'Nguyễn Thị Mai',
      relationship: 'Mẹ',
      method: 'email',
      grantedAt: ctx.clock.now(),
    });
    expect((await status()).parent).toMatchObject({
      state: 'dong_y',
      granterName: 'Nguyễn Thị Mai',
    });
    expect((await prepare()).consent).toMatchObject({ parentNeeded: false, cameraAllowed: true });
    // Agreeing twice changes nothing.
    const again = await publicClient()
      .post('/api/parent-consent/agree')
      .send({ token, name: 'Người khác', relationship: 'Bố' })
      .expect(409);
    expect(again.body.error.code).toBe('ALREADY_AGREED');
  });

  it('refuses an expired link, a made-up one, and a form without a name or relationship', async () => {
    const token = mailedToken();
    await publicClient()
      .post('/api/parent-consent/agree')
      .send({ token, name: '', relationship: 'Mẹ' })
      .expect(400);
    await publicClient()
      .post('/api/parent-consent/agree')
      .send({ token, name: 'Mai', relationship: 'Chị' })
      .expect(400);
    const fake = 'x'.repeat(43);
    expect(
      parentLinkSchema.parse(
        (await publicClient().post('/api/parent-consent/view').send({ token: fake })).body,
      ).state,
    ).toBe('het_han');
    ctx.clock.advance(7 * 86_400_000 + 1_000);
    expect(
      (
        await publicClient()
          .post('/api/parent-consent/agree')
          .send({ token, name: 'Mai', relationship: 'Mẹ' })
          .expect(410)
      ).body.error.code,
    ).toBe('LINK_EXPIRED');
    expect((await status()).parent.state).toBe('chua_gui');
  });
});

describe('the exam without a parent’s consent (criterion 3)', () => {
  it('runs with the camera off and browser proctoring on', async () => {
    await setBirthDate(YOUNG());
    const { attemptId } = (
      await fx.learner.post(`/api/sessions/${sessionId}/start`).send({}).expect(201)
    ).body as { attemptId: string };
    const row = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(row.consentAt).toBeNull();
    const learner = { id: fx.learnerId, role: 'nguoi_hoc' as const };
    const event = (type: string) => ({ attemptId, type, at: ctx.clock.now().toISOString() });
    expect(await ctx.container.proctoring.accept(learner, event('01'))).toBeNull();
    expect(await ctx.container.proctoring.accept(learner, event('04'))).not.toBeNull();
  });

  it('runs with the camera once a parent agreed', async () => {
    await setBirthDate(YOUNG());
    await askParent().expect(200);
    await publicClient()
      .post('/api/parent-consent/agree')
      .send({ token: mailedToken(), name: 'Nguyễn Thị Mai', relationship: 'Mẹ' })
      .expect(200);
    const { attemptId } = (
      await fx.learner.post(`/api/sessions/${sessionId}/start`).send({}).expect(201)
    ).body as { attemptId: string };
    const row = await ctx.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(row.consentAt).toEqual(ctx.clock.now());
  });
});

describe('a high school asks for the birth date first (criterion 4)', () => {
  it('refuses to start without a birth date at a high school, not at a university', async () => {
    await ctx.prisma.schoolConfig.upsert({
      where: { id: 'default' },
      update: { schoolType: 'pho_thong' },
      create: { id: 'default', schoolName: 'THPT Thử', schoolType: 'pho_thong' },
    });
    await setBirthDate(null);
    expect((await prepare()).consent).toMatchObject({ birthDateNeeded: true });
    const res = await fx.learner.post(`/api/sessions/${sessionId}/start`).send({}).expect(409);
    expect(res.body.error.code).toBe('BIRTH_DATE_REQUIRED');
    await setBirthDate(TURNED_16());
    await fx.learner.post(`/api/sessions/${sessionId}/start`).send({}).expect(201);
  });
});
