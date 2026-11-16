import type { Server as HttpServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import type { Logger } from '../common/logger';

/**
 * Real-time channel (section 9.2). The browser reaches it on the same origin as the page
 * (Vite proxy in development, Caddy in production), so no CORS setup is needed.
 * Session authentication and the exam/monitor rooms are added with the features that use them.
 */
export function createSocketServer(httpServer: HttpServer, deps: { logger: Logger }): SocketServer {
  const io = new SocketServer(httpServer, { path: '/socket.io', serveClient: false });

  io.on('connection', (socket) => {
    deps.logger.debug({ socketId: socket.id }, 'socket connected');
    socket.on('disconnect', (reason) => {
      deps.logger.debug({ socketId: socket.id, reason }, 'socket disconnected');
    });
  });

  return io;
}
