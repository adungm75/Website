import type { Server as SocketServer } from 'socket.io';

/** Sends server events to connected browsers; services depend on this, not on Socket.IO. */
export interface Realtime {
  /** To every socket of one user (room `user:<id>`). */
  toUser(userId: string, event: string, payload: unknown): void;
  /** To every teacher watching an exam session on G8 (room `session:<id>`). */
  toSession(examSessionId: string, event: string, payload: unknown): void;
  /** Closes the sockets opened with one login session, once it has signed out. */
  endSession(sessionId: string): void;
  /** Closes every socket of a user whose account is gone. */
  endUser(userId: string): void;
}

export const userRoom = (userId: string) => `user:${userId}`;
export const loginRoom = (sessionId: string) => `login:${sessionId}`;
export const examSessionRoom = (examSessionId: string) => `session:${examSessionId}`;

/**
 * The Socket.IO server is created after the container (it needs the HTTP server), so it is
 * attached later. Until then, and in tests without sockets, events go nowhere: everything they
 * carry is also stored and fetched over HTTP.
 */
export class SocketRelay implements Realtime {
  private io: SocketServer | undefined;

  attach(io: SocketServer): void {
    this.io = io;
  }

  toUser(userId: string, event: string, payload: unknown): void {
    this.io?.to(userRoom(userId)).emit(event, payload);
  }

  toSession(examSessionId: string, event: string, payload: unknown): void {
    this.io?.to(examSessionRoom(examSessionId)).emit(event, payload);
  }

  endSession(sessionId: string): void {
    this.io?.in(loginRoom(sessionId)).disconnectSockets(true);
  }

  endUser(userId: string): void {
    this.io?.in(userRoom(userId)).disconnectSockets(true);
  }
}
