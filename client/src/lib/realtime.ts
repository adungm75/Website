import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';

/** The part of a Socket.IO client the pages use: listening to server events. */
export interface RealtimeClient {
  on(event: string, listener: (payload: unknown) => void): void;
  off(event: string, listener: (payload: unknown) => void): void;
}

/**
 * One connection per tab, opened the first time a page listens. The session cookie goes with
 * the handshake (same origin), and Socket.IO reconnects by itself after a network loss.
 */
let factory: () => RealtimeClient = () =>
  io({ path: '/socket.io', transports: ['websocket', 'polling'] });
let client: RealtimeClient | undefined;

function realtime(): RealtimeClient {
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

/** A client that only delivers what a test emits. */
export class FakeRealtime implements RealtimeClient {
  private readonly listeners = new Map<string, Set<(payload: unknown) => void>>();

  on(event: string, listener: (payload: unknown) => void): void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
  }

  off(event: string, listener: (payload: unknown) => void): void {
    this.listeners.get(event)?.delete(listener);
  }

  emit(event: string, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(payload);
  }
}
