import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SocketIoRealtime } from './realtime';

/** A socket that keeps what is emitted, and the acknowledgement callbacks. */
function fakeSocket() {
  const emitted: { event: string; args: unknown[] }[] = [];
  const socket = {
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn((event: string, ...args: unknown[]) => {
      emitted.push({ event, args });
    }),
    volatile: { emit: vi.fn() },
    timeout: vi.fn(),
  };
  return { emitted, socket: socket as unknown as Socket };
}

afterEach(() => vi.useRealTimers());

describe('SocketIoRealtime.request', () => {
  it('resolves with the server’s answer', async () => {
    const { emitted, socket } = fakeSocket();
    const answer = new SocketIoRealtime(socket).request('proctor:event', { a: 1 }, 30_000);
    const ack = emitted[0]!.args[1] as (answer: unknown) => void;
    ack({ kept: true, violationId: 'vp1' });
    await expect(answer).resolves.toEqual({ kept: true, violationId: 'vp1' });
  });

  it('gives up waiting after the timeout without taking the message back (US-39 review)', async () => {
    vi.useFakeTimers();
    const { emitted, socket } = fakeSocket();
    const answer = new SocketIoRealtime(socket).request('proctor:event', { a: 1 }, 30_000);
    const caught = answer.catch((error: unknown) => error);
    vi.advanceTimersByTime(30_000);
    expect(await caught).toBeInstanceOf(Error);
    // A plain emit: Socket.IO keeps it buffered until connected again, however long it takes;
    // its `timeout()` would have dropped it from the buffer.
    expect(emitted).toEqual([{ event: 'proctor:event', args: [{ a: 1 }, expect.any(Function)] }]);
    expect(
      (socket as unknown as { timeout: ReturnType<typeof vi.fn> }).timeout,
    ).not.toHaveBeenCalled();
  });
});
