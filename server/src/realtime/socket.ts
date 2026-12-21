import type { Server as HttpServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { toWebHeaders, type Authenticate, type SessionUser } from '../common/authz';
import type { Env } from '../common/env';
import type { Logger } from '../common/logger';
import type { MonitorService } from '../proctoring/monitor.service';
import type { ProctoringService } from '../proctoring/proctoring.service';
import { examSessionRoom, loginRoom, userRoom } from './relay';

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
    proctoring: Pick<ProctoringService, 'accept' | 'heartbeat'>;
    monitor: Pick<MonitorService, 'canWatch'>;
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
    // message arrived, whether it was kept and in which violation, for its photo (US-39);
    // nothing about counting goes back this way.
    socket.on('proctor:event', (payload: unknown, ack?: unknown) => {
      if (!user.sessionId) return;
      deps.proctoring
        .accept(user, payload)
        .then(
          (violationId) =>
            typeof ack === 'function' &&
            ack(violationId ? { kept: true, violationId } : { kept: false }),
        )
        .catch((error: unknown) => {
          deps.logger.error({ err: error, userId: user.id }, 'could not record a proctoring event');
          if (typeof ack === 'function') ack({ kept: false });
        });
    });
    // G8 (US-34): a teacher joins the room of a session they may watch.
    socket.on('monitor:join', (payload: unknown, ack?: unknown) => {
      const sessionId = (payload as { sessionId?: unknown } | null)?.sessionId;
      const reply = (ok: boolean) => typeof ack === 'function' && ack({ ok });
      if (typeof sessionId !== 'string' || sessionId.length > 64) return reply(false);
      deps.monitor
        .canWatch(user, sessionId)
        .then(async (ok) => {
          if (ok) await socket.join(examSessionRoom(sessionId));
          reply(ok);
        })
        .catch((error: unknown) => {
          deps.logger.error({ err: error, userId: user.id }, 'could not join a monitor room');
          reply(false);
        });
    });
    socket.on('monitor:leave', (payload: unknown) => {
      const sessionId = (payload as { sessionId?: unknown } | null)?.sessionId;
      if (typeof sessionId === 'string') void socket.leave(examSessionRoom(sessionId));
    });
    socket.on('attempt:heartbeat', (payload: unknown) => {
      if (!user.sessionId) return;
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
