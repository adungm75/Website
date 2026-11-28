import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { NOTIFICATION_EVENT, notificationListSchema, notificationSchema } from '@app/shared';
import { io as connect, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { APP_ORIGIN, browser, signUpVerified, TEST_PASSWORD, type Browser } from '../../test/http';
import { createApp } from '../app';
import { createSocketServer } from '../realtime/socket';

const ctx = createTestContext();
const app = createApp(ctx.container);

let an: Browser;
let binh: Browser;
let anId: string;
let binhId: string;

beforeEach(async () => {
  await ctx.reset();
  an = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  binh = await signUpVerified(app, ctx, { email: 'binh@example.com', name: 'Trần Thị Bình' });
  anId = (await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'an@example.com' } })).id;
  binhId = (await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'binh@example.com' } })).id;
  ctx.mail.length = 0;
});
afterAll(() => ctx.close());

const NOTICE = {
  type: 'session.assigned',
  title: 'Có ca thi mới',
  body: 'Ca "Giữa kì" của lớp Nhóm 01 mở lúc 08:00 · 01/12/2026.',
  link: '/lich-thi',
};

const list = async (client: Browser) =>
  notificationListSchema.parse((await client.get('/api/notifications').expect(200)).body);

describe('US-24 · notifications in the web', () => {
  it('lists a user’s own notifications, newest first, with the unread count', async () => {
    await ctx.container.notifications.notify([{ id: anId, email: null }], NOTICE);
    ctx.clock.advance(60_000);
    await ctx.container.notifications.notify([{ id: anId, email: null }], {
      ...NOTICE,
      title: 'Sắp mở',
    });
    const mine = await list(an);
    expect(mine.unread).toBe(2);
    expect(mine.items.map((item) => item.title)).toEqual(['Sắp mở', 'Có ca thi mới']);
    expect(mine.items[0]).toMatchObject({ link: '/lich-thi', read: false });
    expect((await list(binh)).items).toEqual([]);
  });

  it('marks the given notifications read, or all of them (criterion 2)', async () => {
    await ctx.container.notifications.notify([{ id: anId, email: null }], NOTICE);
    await ctx.container.notifications.notify([{ id: anId, email: null }], NOTICE);
    const [first] = (await list(an)).items;
    await an
      .post('/api/notifications/read')
      .send({ ids: [first!.id] })
      .expect(204);
    expect((await list(an)).unread).toBe(1);
    await an.post('/api/notifications/read').send({}).expect(204);
    expect((await list(an)).unread).toBe(0);
  });

  it('never marks another user’s notifications', async () => {
    await ctx.container.notifications.notify([{ id: binhId, email: null }], NOTICE);
    const [theirs] = (await list(binh)).items;
    await an
      .post('/api/notifications/read')
      .send({ ids: [theirs!.id] })
      .expect(204);
    expect((await list(binh)).unread).toBe(1);
  });

  it('refuses ids that are not a list of strings', async () => {
    await an.post('/api/notifications/read').send({ ids: 'n1' }).expect(400);
    await an
      .post('/api/notifications/read')
      .send({ ids: [1] })
      .expect(400);
  });

  it('only links inside the app', async () => {
    await expect(
      ctx.container.notifications.notify([{ id: anId, email: null }], {
        ...NOTICE,
        link: '//evil.example',
      }),
    ).rejects.toThrow();
  });

  it('is for signed-in users only', async () => {
    await browser(app).get('/api/notifications').expect(401);
    await browser(app).post('/api/notifications/read').send({}).expect(401);
  });
});

describe('US-24 · e-mail (criterion 3)', () => {
  it('also e-mails recipients who have an address, when asked to', async () => {
    await ctx.container.notifications.notify(
      [
        { id: anId, email: 'an@example.com' },
        { id: binhId, email: null },
      ],
      NOTICE,
      { email: true },
    );
    expect(ctx.mail).toEqual([
      {
        to: 'an@example.com',
        subject: 'Có ca thi mới',
        text: expect.stringContaining('Ca "Giữa kì" của lớp Nhóm 01'),
      },
    ]);
    expect(ctx.mail[0]!.text).toContain('http://localhost:5173/lich-thi');
    expect((await list(binh)).unread).toBe(1);
  });

  it('keeps the notification when the e-mail cannot be sent', async () => {
    const mailer = ctx.container.mailer!;
    const send = mailer.send;
    // A mailer that always fails stands in for an SMTP server that is down.
    mailer.send = async () => {
      throw new Error('SMTP down');
    };
    try {
      await ctx.container.notifications.notify([{ id: anId, email: 'an@example.com' }], NOTICE, {
        email: true,
      });
    } finally {
      mailer.send = send;
    }
    expect((await list(an)).unread).toBe(1);
  });
});

describe('US-24 · pushed over Socket.IO without reloading (criterion 1)', () => {
  let httpServer: HttpServer | undefined;
  let socket: ClientSocket | undefined;

  afterEach(async () => {
    socket?.disconnect();
    await new Promise<void>((resolve) =>
      httpServer ? httpServer.close(() => resolve()) : resolve(),
    );
  });

  async function cookieOf(email: string): Promise<string> {
    const res = await request(app)
      .post('/api/auth/sign-in/email')
      .set('Origin', APP_ORIGIN)
      .send({ email, password: TEST_PASSWORD })
      .expect(200);
    const cookies = res.headers['set-cookie'] as unknown as string[];
    return cookies.map((cookie) => cookie.split(';')[0]).join('; ');
  }

  async function serve() {
    httpServer = createServer(app);
    const io = createSocketServer(httpServer, ctx.container);
    ctx.container.realtime.attach(io);
    await new Promise<void>((resolve) => httpServer!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  }

  it('delivers a new notification to its recipient at once', async () => {
    const url = await serve();
    socket = connect(url, {
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: { cookie: await cookieOf('an@example.com') },
    });
    await new Promise<void>((resolve, reject) => {
      socket!.once('connect', resolve);
      socket!.once('connect_error', reject);
    });
    const received = new Promise<unknown>((resolve) => socket!.once(NOTIFICATION_EVENT, resolve));
    await ctx.container.notifications.notify([{ id: anId, email: null }], NOTICE);
    expect(notificationSchema.parse(await received)).toMatchObject({
      title: 'Có ca thi mới',
      read: false,
    });
  });

  async function connected(url: string, cookie: string) {
    const client = connect(url, {
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: { cookie },
    });
    await new Promise<void>((resolve, reject) => {
      client.once('connect', resolve);
      client.once('connect_error', reject);
    });
    return client;
  }

  it('never delivers one user’s notification to another', async () => {
    const url = await serve();
    socket = await connected(url, await cookieOf('binh@example.com'));
    let received = false;
    socket.on(NOTIFICATION_EVENT, () => (received = true));
    await ctx.container.notifications.notify([{ id: anId, email: null }], NOTICE);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(received).toBe(false);
  });

  it('closes the socket of a login once it signs out', async () => {
    const url = await serve();
    const cookie = await cookieOf('an@example.com');
    socket = await connected(url, cookie);
    const closed = new Promise<string>((resolve) => socket!.once('disconnect', resolve));
    await request(app)
      .post('/api/auth/sign-out')
      .set('Origin', APP_ORIGIN)
      .set('Cookie', cookie)
      .send({})
      .expect(200);
    expect(await closed).toBe('io server disconnect');
  });

  it('refuses a socket opened from another origin', async () => {
    const url = await serve();
    socket = connect(url, {
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: { cookie: await cookieOf('an@example.com'), origin: 'https://evil.example' },
    });
    await new Promise<Error>((resolve) => socket!.once('connect_error', resolve));
    expect(socket.connected).toBe(false);
  });

  it('refuses a socket without a session', async () => {
    const url = await serve();
    socket = connect(url, { transports: ['websocket'], reconnection: false });
    const error = await new Promise<Error>((resolve) => socket!.once('connect_error', resolve));
    expect(error.message).toBe('UNAUTHENTICATED');
  });
});
