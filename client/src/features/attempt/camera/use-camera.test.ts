import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CameraPorts } from './camera-monitor';
import { useCamera } from './use-camera';

/** Ports whose every camera stream and worker is remembered, to check they are released. */
function fakePorts() {
  const tracks: { stop: ReturnType<typeof vi.fn> }[] = [];
  const workers: { terminate: ReturnType<typeof vi.fn> }[] = [];
  const ports = (): CameraPorts => ({
    getUserMedia: () => {
      const track = { stop: vi.fn(), onended: null };
      tracks.push(track);
      return Promise.resolve({
        getTracks: () => [track],
        getVideoTracks: () => [track],
      } as unknown as MediaStream);
    },
    createWorker: () => {
      const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null };
      workers.push(worker);
      return worker as unknown as Worker;
    },
    openVideo: () => ({ ready: () => false, grab: vi.fn(), capture: vi.fn(), close: vi.fn() }),
    now: () => 0,
  });
  return { ports, tracks, workers };
}

const settle = () => act(() => Promise.resolve());

describe('useCamera', () => {
  it('opens the camera only while enabled, and releases it when turned off', async () => {
    const fake = fakePorts();
    const { result, rerender } = renderHook(
      ({ on }) => useCamera('may_tinh', on, undefined, fake.ports),
      { initialProps: { on: false } },
    );
    expect(result.current.status).toBeNull();
    expect(fake.tracks).toHaveLength(0);

    rerender({ on: true });
    await settle();
    expect(result.current.status).toEqual({ kind: 'running', faces: null });
    expect(result.current.stream).not.toBeNull();

    rerender({ on: false });
    expect(fake.tracks[0]!.stop).toHaveBeenCalled();
    expect(fake.workers[0]!.terminate).toHaveBeenCalled();
    expect(result.current.status).toBeNull();
  });

  it('asks again on retry, releasing the camera it had', async () => {
    const fake = fakePorts();
    const { result } = renderHook(() => useCamera('may_tinh', true, undefined, fake.ports));
    await settle();
    act(() => result.current.retry());
    await settle();
    expect(fake.tracks).toHaveLength(2);
    expect(fake.tracks[0]!.stop).toHaveBeenCalled();
    expect(fake.tracks[1]!.stop).not.toHaveBeenCalled();
  });

  it('releases the camera when the page goes', async () => {
    const fake = fakePorts();
    const { unmount } = renderHook(() => useCamera('dien_thoai', true, undefined, fake.ports));
    await settle();
    unmount();
    expect(fake.tracks[0]!.stop).toHaveBeenCalled();
    expect(fake.workers[0]!.terminate).toHaveBeenCalled();
  });
});
