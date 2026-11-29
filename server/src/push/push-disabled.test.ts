import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, startAttempt, type ExamFixture } from '../../test/exam-fixture';
import { createApp } from '../app';
import { createPushSender, DisabledPushSender } from './push-sender';

const ctx = createTestContext();
const app = createApp(ctx.container);
let fx: ExamFixture;

beforeEach(async () => {
  await ctx.reset();
  fx = await examFixture(app, ctx);
});
afterAll(() => ctx.close());

describe('US-37 criterion 2 · without VAPID keys', () => {
  it('builds no push sender, so push is off', () => {
    expect(createPushSender({})).toBeInstanceOf(DisabledPushSender);
    expect(createPushSender({ VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '' })).toBeInstanceOf(
      DisabledPushSender,
    );
    // Keys that web-push refuses turn push off at start, not at every alert.
    expect(
      createPushSender({ VAPID_PUBLIC_KEY: 'not-a-key', VAPID_PRIVATE_KEY: 'nope' }),
    ).toBeInstanceOf(DisabledPushSender);
  });

  it('says push is off, refuses subscriptions, and still notifies in the web', async () => {
    expect((await fx.teacher.get('/api/push/config').expect(200)).body).toEqual({
      enabled: false,
      publicKey: null,
    });
    await fx.teacher
      .post('/api/push/subscriptions')
      .send({ endpoint: 'https://fcm.googleapis.com/fcm/send/1', keys: { p256dh: 'k', auth: 'a' } })
      .expect(409);

    const sessionId = (await openSession(ctx, fx)).id;
    const attemptId = await startAttempt(fx, sessionId);
    for (const type of ['04', '05', '07']) {
      await ctx.container.proctoring.receive(
        { id: fx.learnerId, role: 'nguoi_hoc' },
        { attemptId, type, at: ctx.clock.now().toISOString() },
      );
      ctx.clock.advance(4_000);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    const teacher = await ctx.prisma.user.findUniqueOrThrow({
      where: { email: 'tuan@example.com' },
    });
    expect(await ctx.prisma.notification.count({ where: { recipientId: teacher.id } })).toBe(1);
  });
});
