import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import pino from 'pino';
import { io as connect, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../common/authz';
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
      proctoring: { receive: async () => false, heartbeat: async () => undefined },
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
      auth: { authenticate: async () => ({ id: 'u1', role: 'nguoi_hoc' }) as SessionUser },
      env: { APP_URL: 'http://localhost:5173' },
      proctoring: {
        receive: async (actor, payload) => {
          received.push({ actor: actor.id, payload });
          return true;
        },
        heartbeat: async (actor, payload) => {
          beats.push({ actor: actor.id, payload });
        },
      },
    });
    await new Promise<void>((resolve) => httpServer!.listen(0, '127.0.0.1', resolve));
    const { port } = httpServer.address() as AddressInfo;
    client = connect(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      reconnection: false,
    });

    const event = { attemptId: 'a1', type: '04', at: '2026-12-01T01:00:00.000Z' };
    const ack = await client.timeout(2000).emitWithAck('proctor:event', event);
    expect(ack).toEqual({ kept: true });
    client.emit('attempt:heartbeat', { attemptId: 'a1' });
    await expect.poll(() => beats).toEqual([{ actor: 'u1', payload: { attemptId: 'a1' } }]);
    expect(received).toEqual([{ actor: 'u1', payload: event }]);
    await io.close();
  });
});
