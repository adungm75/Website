import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';

/** The part of a Socket.IO client the pages use: server events, and messages to the server. */
export interface RealtimeClient {
  on(event: string, listener: (payload: unknown) => void): void;
  off(event: string, listener: (payload: unknown) => void): void;
  /** Kept and sent once connected again when the network is down (Socket.IO's own buffer). */
  emit(event: string, payload: unknown): void;
  /** Dropped when not connected: for messages that are stale once late, such as heartbeats. */
  emitVolatile(event: string, payload: unknown): void;
  /**
   * Like `emit` (kept and sent once connected again, however long that takes), and waits for the
   * server's answer: the promise rejects after `timeoutMs`, but the message is not dropped.
   */
  request(event: string, payload: unknown, timeoutMs: number): Promise<unknown>;
}

/** The real connection, behind the interface the pages use. */
export class SocketIoRealtime implements RealtimeClient {
  constructor(
    private readonly socket: Pick<Socket, 'on' | 'off' | 'emit' | 'volatile'> = io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
    }),
  ) {}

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

  request(event: string, payload: unknown, timeoutMs: number): Promise<unknown> {
    // Not `socket.timeout()`: on timeout it takes the message out of the send buffer, and an
    // event sent while offline for longer would never reach the server. Here only the wait ends.
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No answer to ${event}`)), timeoutMs);
      this.socket.emit(event, payload, (answer: unknown) => {
        clearTimeout(timer);
        resolve(answer);
      });
    });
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

  /** The server's answer to `request`; a test may replace it. */
  answer: (event: string, payload: unknown) => unknown = () => ({ kept: false });

  async request(event: string, payload: unknown): Promise<unknown> {
    this.sent.push({ event, payload });
    return this.answer(event, payload);
  }

  /** A server event, as if it had come over the socket. */
  deliver(event: string, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(payload);
  }
}
