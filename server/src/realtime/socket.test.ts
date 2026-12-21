import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import pino from 'pino';
import { io as connect, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../common/authz';
import { SocketRelay } from './relay';
import { createSocketServer } from './socket';

let httpServer: HttpServer | undefined;
let client: ClientSocket | undefined;

afterEach(async () => {
  client?.disconnect();
  await new Promise<void>((resolve) =>
    httpServer ? httpServer.close(() => resolve()) : resolve(),
  );
});

describe('Socket.IO server', () => {
  it('accepts a websocket connection on /socket.io once the session is known', async () => {
    httpServer = createServer();
    const io = createSocketServer(httpServer, {
      logger: pino({ level: 'silent' }),
      auth: { authenticate: async () => ({ id: 'u1' }) as SessionUser },
      env: { APP_URL: 'http://localhost:5173' },
      proctoring: { accept: async () => null, heartbeat: async () => undefined },
      monitor: { canWatch: async () => false },
    });
    await new Promise<void>((resolve) => httpServer!.listen(0, '127.0.0.1', resolve));
    const { port } = httpServer.address() as AddressInfo;

    client = connect(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      reconnection: false,
    });
    await new Promise<void>((resolve, reject) => {
      client!.once('connect', resolve);
      client!.once('connect_error', reject);
    });

    expect(client.connected).toBe(true);
    expect(io.engine.clientsCount).toBe(1);
    await io.close();
  });

  it('passes exam events and heartbeats to proctoring, as the signed-in user (US-31)', async () => {
    const received: unknown[] = [];
    const beats: unknown[] = [];
    httpServer = createServer();
    const io = createSocketServer(httpServer, {
      logger: pino({ level: 'silent' }),
      auth: {
        authenticate: async () =>
          ({ id: 'u1', role: 'nguoi_hoc', sessionId: 'login-1' }) as SessionUser,
      },
      env: { APP_URL: 'http://localhost:5173' },
      proctoring: {
        accept: async (actor, payload) => {
          received.push({ actor: actor.id, payload });
          return 'vp1';
        },
        heartbeat: async (actor, payload) => {
          beats.push({ actor: actor.id, payload });
        },
      },
      monitor: { canWatch: async () => false },
    });
    await new Promise<void>((resolve) => httpServer!.listen(0, '127.0.0.1', resolve));
    const { port } = httpServer.address() as AddressInfo;
    client = connect(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      reconnection: false,
    });

    const event = { attemptId: 'a1', type: '04', at: '2026-12-01T01:00:00.000Z' };
    const ack = await client.timeout(2000).emitWithAck('proctor:event', event);
    // The violation it went into, for the photo (US-39).
    expect(ack).toEqual({ kept: true, violationId: 'vp1' });
    client.emit('attempt:heartbeat', { attemptId: 'a1' });
    await expect.poll(() => beats).toEqual([{ actor: 'u1', payload: { attemptId: 'a1' } }]);
    expect(received).toEqual([{ actor: 'u1', payload: event }]);
    await io.close();
  });

  it('lets into a session room only the sockets the monitor allows (US-34 criterion 5)', async () => {
    httpServer = createServer();
    const io = createSocketServer(httpServer, {
      logger: pino({ level: 'silent' }),
      auth: {
        authenticate: async (headers) =>
          ({ id: headers.get('x-user') ?? 'nobody', role: 'nguoi_day' }) as SessionUser,
      },
      env: { APP_URL: 'http://localhost:5173' },
      proctoring: { accept: async () => null, heartbeat: async () => undefined },
      monitor: { canWatch: async (actor, sessionId) => actor.id === 'gv1' && sessionId === 'ca1' },
    });
    const relay = new SocketRelay();
    relay.attach(io);
    await new Promise<void>((resolve) => httpServer!.listen(0, '127.0.0.1', resolve));
    const { port } = httpServer.address() as AddressInfo;
    const open = (user: string) =>
      connect(`http://127.0.0.1:${port}`, {
        transports: ['websocket'],
        reconnection: false,
        extraHeaders: { 'x-user': user },
      });
    const owner = open('gv1');
    const stranger = open('gv2');
    client = owner;
    try {
      expect(await owner.timeout(2000).emitWithAck('monitor:join', { sessionId: 'ca1' })).toEqual({
        ok: true,
      });
      expect(
        await stranger.timeout(2000).emitWithAck('monitor:join', { sessionId: 'ca1' }),
      ).toEqual({ ok: false });
      expect(await stranger.timeout(2000).emitWithAck('monitor:join', { sessionId: 42 })).toEqual({
        ok: false,
      });
      expect(
        await stranger.timeout(2000).emitWithAck('monitor:join', { sessionId: 'x'.repeat(65) }),
      ).toEqual({ ok: false });

      const seen: string[] = [];
      owner.on('monitor:event', () => seen.push('gv1'));
      stranger.on('monitor:event', () => seen.push('gv2'));
      relay.toSession('ca1', 'monitor:event', { kind: 'started' });
      await expect.poll(() => seen).toEqual(['gv1']);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(seen).toEqual(['gv1']);
    } finally {
      stranger.disconnect();
      await io.close();
    }
  });
});
