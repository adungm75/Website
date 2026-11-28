import type { Server as HttpServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { toWebHeaders, type Authenticate, type SessionUser } from '../common/authz';
import type { Env } from '../common/env';
import type { Logger } from '../common/logger';
import type { ProctoringService } from '../proctoring/proctoring.service';
import { loginRoom, userRoom } from './relay';

/**
 * Real-time channel (section 9.2). The browser reaches it on the same origin as the page
 * (Vite proxy in development, Caddy in production), so no CORS setup is needed. The session
 * cookie is checked at the handshake; each socket joins the room of its user and of its login
 * session (closed at sign-out).
 */
export function createSocketServer(
  httpServer: HttpServer,
  deps: {
    logger: Logger;
    auth: { authenticate: Authenticate };
    env: Pick<Env, 'APP_URL'>;
    proctoring: Pick<ProctoringService, 'receive' | 'heartbeat'>;
  },
): SocketServer {
  const io = new SocketServer(httpServer, {
    path: '/socket.io',
    serveClient: false,
    // A websocket skips CORS: a page of another origin (even of the same site, which the
    // SameSite cookie lets through) must not open one with the user's cookie.
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      callback(null, origin === undefined || origin === deps.env.APP_URL);
    },
  });

  io.use((socket, next) => {
    deps.auth
      .authenticate(toWebHeaders(socket.handshake.headers))
      .then((user) => {
        if (!user) return next(new Error('UNAUTHENTICATED'));
        socket.data.user = user satisfies SessionUser;
        next();
      })
      .catch((error: unknown) => {
        deps.logger.warn({ err: error }, 'socket authentication failed');
        next(new Error('UNAUTHENTICATED'));
      });
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as SessionUser;
    void socket.join(
      user.sessionId ? [userRoom(user.id), loginRoom(user.sessionId)] : userRoom(user.id),
    );
    deps.logger.debug({ socketId: socket.id, userId: user.id }, 'socket connected');

    // The exam page (US-31): browser events and heartbeats. The acknowledgement only says the
    // message arrived and whether it was kept; nothing about counting goes back this way.
    socket.on('proctor:event', (payload: unknown, ack?: unknown) => {
      deps.proctoring
        .receive(user, payload)
        .then((kept) => typeof ack === 'function' && ack({ kept }))
        .catch((error: unknown) => {
          deps.logger.error({ err: error, userId: user.id }, 'could not record a proctoring event');
          if (typeof ack === 'function') ack({ kept: false });
        });
    });
    socket.on('attempt:heartbeat', (payload: unknown) => {
      deps.proctoring.heartbeat(user, payload).catch((error: unknown) => {
        deps.logger.error({ err: error, userId: user.id }, 'could not record a heartbeat');
      });
    });
    socket.on('disconnect', (reason) => {
      deps.logger.debug({ socketId: socket.id, reason }, 'socket disconnected');
    });
  });

  return io;
}
