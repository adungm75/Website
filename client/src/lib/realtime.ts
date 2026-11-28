import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';

/** The part of a Socket.IO client the pages use: server events, and messages to the server. */
export interface RealtimeClient {
  on(event: string, listener: (payload: unknown) => void): void;
  off(event: string, listener: (payload: unknown) => void): void;
  /** Kept and sent once connected again when the network is down (Socket.IO's own buffer). */
  emit(event: string, payload: unknown): void;
  /** Dropped when not connected: for messages that are stale once late, such as heartbeats. */
  emitVolatile(event: string, payload: unknown): void;
}

/** The real connection, behind the interface the pages use. */
class SocketIoRealtime implements RealtimeClient {
  private readonly socket = io({ path: '/socket.io', transports: ['websocket', 'polling'] });

  on(event: string, listener: (payload: unknown) => void): void {
    this.socket.on(event, listener);
  }

  off(event: string, listener: (payload: unknown) => void): void {
    this.socket.off(event, listener);
  }

  emit(event: string, payload: unknown): void {
    this.socket.emit(event, payload);
  }

  emitVolatile(event: string, payload: unknown): void {
    this.socket.volatile.emit(event, payload);
  }
}

/**
 * One connection per tab, opened the first time a page listens. The session cookie goes with
 * the handshake (same origin), and Socket.IO reconnects by itself after a network loss.
 */
let factory: () => RealtimeClient = () => new SocketIoRealtime();
let client: RealtimeClient | undefined;

export function realtime(): RealtimeClient {
  client ??= factory();
  return client;
}

/** For tests: replaces the connection (and drops the current one). */
export function setRealtimeFactory(next: () => RealtimeClient): void {
  factory = next;
  client = undefined;
}

/** Calls `listener` for every `event` while the component is shown. */
export function useRealtimeEvent(event: string, listener: (payload: unknown) => void): void {
  const latest = useRef(listener);
  useEffect(() => {
    latest.current = listener;
  });
  useEffect(() => {
    const handler = (payload: unknown) => latest.current(payload);
    const connection = realtime();
    connection.on(event, handler);
    return () => connection.off(event, handler);
  }, [event]);
}

/** A client that only delivers what a test emits, and keeps what the page sends. */
export class FakeRealtime implements RealtimeClient {
  private readonly listeners = new Map<string, Set<(payload: unknown) => void>>();
  readonly sent: { event: string; payload: unknown }[] = [];

  on(event: string, listener: (payload: unknown) => void): void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
  }

  off(event: string, listener: (payload: unknown) => void): void {
    this.listeners.get(event)?.delete(listener);
  }

  /** What the page sends: kept for the test to read. */
  emit(event: string, payload: unknown): void {
    this.sent.push({ event, payload });
  }

  emitVolatile(event: string, payload: unknown): void {
    this.sent.push({ event, payload });
  }

  /** A server event, as if it had come over the socket. */
  deliver(event: string, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(payload);
  }
}
