import { pushConfigSchema } from '@app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { examFixture, openSession, startAttempt, type ExamFixture } from '../../test/exam-fixture';
import { createApp } from '../app';

/** Every push the system tried to send, and endpoints that answer "gone". */
const sent: { endpoint: string; payload: unknown }[] = [];
const gone = new Set<string>();
const failing = new Set<string>();

const ctx = createTestContext(
  {},
  {
    pushSender: {
      enabled: true,
      publicKey: 'BPublicKeyForTests',
      async send(subscription, payload) {
        if (failing.has(subscription.endpoint)) throw new Error('push service down');
        sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) });
        return gone.has(subscription.endpoint) ? 'gone' : 'sent';
      },
    },
  },
);
const app = createApp(ctx.container);
let fx: ExamFixture;
let sessionId: string;
let attemptId: string;

const subscription = (endpoint: string) => ({
  endpoint,
  keys: { p256dh: 'BKey', auth: 'secret' },
});
const send = (type: string) =>
  ctx.container.proctoring.receive(
    { id: fx.learnerId, role: 'nguoi_hoc' },
    { attemptId, type, at: ctx.clock.now().toISOString() },
  );
/** Counted violations 4 seconds apart, up to `level`. */
async function reach(level: number) {
  for (const type of ['04', '05', '07', '10'].slice(0, level)) {
    await send(type);
    ctx.clock.advance(4_000);
  }
}
const teacherNotices = async () => {
  const teacher = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'tuan@example.com' } });
  return ctx.prisma.notification.findMany({ where: { recipientId: teacher.id } });
};
/** Alerts go out after the event is answered; give them a moment. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

beforeEach(async () => {
  await ctx.reset();
  sent.length = 0;
  gone.clear();
  failing.clear();
  fx = await examFixture(app, ctx);
  sessionId = (await openSession(ctx, fx, { title: 'Giữa kì' })).id;
  attemptId = await startAttempt(fx, sessionId);
});
afterAll(() => ctx.close());

describe('Web Push subscriptions (US-37)', () => {
  it('gives the public key, and keeps a teacher’s subscription once', async () => {
    const config = pushConfigSchema.parse(
      (await fx.teacher.get('/api/push/config').expect(200)).body,
    );
    expect(config).toEqual({ enabled: true, publicKey: 'BPublicKeyForTests' });
    await fx.teacher
      .post('/api/push/subscriptions')
      .send(subscription('https://fcm.googleapis.com/fcm/send/1'))
      .expect(204);
    await fx.teacher
      .post('/api/push/subscriptions')
      .send(subscription('https://fcm.googleapis.com/fcm/send/1'))
      .expect(204);
    expect(await ctx.prisma.pushSubscription.count()).toBe(1);
    await fx.teacher
      .delete('/api/push/subscriptions')
      .send({ endpoint: 'https://fcm.googleapis.com/fcm/send/1' })
      .expect(204);
    expect(await ctx.prisma.pushSubscription.count()).toBe(0);
  });

  it('is for teachers only, and checks the subscription', async () => {
    await fx.learner
      .post('/api/push/subscriptions')
      .send(subscription('https://fcm.googleapis.com/fcm/send/2'))
      .expect(403);
    await fx.teacher.post('/api/push/subscriptions').send({ endpoint: 'not a url' }).expect(400);
    // Only the browsers' push services: never an address the server would post into.
    for (const endpoint of [
      'http://fcm.googleapis.com/fcm/send/3',
      'https://10.0.0.5/push',
      'https://localhost/push',
      'https://internal.local/push',
      'https://fcm.googleapis.com.evil.example/x',
      'https://fcm.googleapis.com:8443/x',
    ]) {
      await fx.teacher.post('/api/push/subscriptions').send(subscription(endpoint)).expect(400);
    }
    for (const endpoint of [
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ]) {
      await fx.teacher.post('/api/push/subscriptions').send(subscription(endpoint)).expect(204);
    }
  });

  it('does not let another account take over a subscription', async () => {
    await fx.teacher
      .post('/api/push/subscriptions')
      .send(subscription('https://fcm.googleapis.com/fcm/send/mine'))
      .expect(204);
    const admin = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'binh@example.com' } });
    await ctx.prisma.user.update({ where: { id: admin.id }, data: { role: 'nguoi_day' } });
    await fx.other
      .post('/api/push/subscriptions')
      .send(subscription('https://fcm.googleapis.com/fcm/send/mine'))
      .expect(409);
    const row = await ctx.prisma.pushSubscription.findUniqueOrThrow({
      where: { endpoint: 'https://fcm.googleapis.com/fcm/send/mine' },
    });
    expect(row.userId).not.toBe(admin.id);
  });
});

describe('an alert that fails never holds up the learner', () => {
  it('keeps the violation when the push service fails', async () => {
    await fx.teacher
      .post('/api/push/subscriptions')
      .send(subscription('https://fcm.googleapis.com/fcm/send/broken'))
      .expect(204);
    failing.add('https://fcm.googleapis.com/fcm/send/broken');
    await reach(2);
    expect(await send('07')).toBe(true);
    await settle();
    expect(await ctx.prisma.violation.count({ where: { attemptId, level: 3 } })).toBe(1);
    expect(await ctx.prisma.pushSubscription.count()).toBe(1);
  });
});

describe('US-37 criterion 1 · red alerts and stops reach the teacher', () => {
  it('pushes and notifies in the web at level 3 and at the stop, not before', async () => {
    await fx.teacher
      .post('/api/push/subscriptions')
      .send(subscription('https://fcm.googleapis.com/fcm/send/1'))
      .expect(204);
    await reach(2);
    await settle();
    expect(sent).toEqual([]);
    expect(await teacherNotices()).toEqual([]);

    await reach(1).then(() => undefined);
    // Third counted violation (the helper started again from 04, 4 s later): red alert.
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.payload).toMatchObject({
      title: 'Báo đỏ · Nguyễn Văn An',
      body: expect.stringContaining('vi phạm 3/3'),
      url: `/gv/ca-thi/${sessionId}/giam-sat`,
    });
    const notices = await teacherNotices();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      title: 'Báo đỏ · Nguyễn Văn An',
      link: `/gv/ca-thi/${sessionId}/giam-sat`,
    });

    await send('10');
    await settle();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.payload).toMatchObject({ title: 'Dừng bài · Nguyễn Văn An' });
  });

  it('forgets a subscription the push service says is gone', async () => {
    await fx.teacher
      .post('/api/push/subscriptions')
      .send(subscription('https://fcm.googleapis.com/fcm/send/old'))
      .expect(204);
    gone.add('https://fcm.googleapis.com/fcm/send/old');
    await reach(3);
    await settle();
    expect(sent).toHaveLength(1);
    expect(await ctx.prisma.pushSubscription.count()).toBe(0);
  });
});
