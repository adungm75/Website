import { describe, expect, it, vi } from 'vitest';
import { EvidenceSender, EvidenceUploadError, fitJpeg, scaledSize } from './evidence';

const blobOf = (bytes: number) => new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' });

describe('scaledSize: at most 640 px on the longer side (US-39 criterion 1)', () => {
  it('keeps a small frame, and shrinks a larger one keeping its shape', () => {
    expect(scaledSize(640, 480)).toEqual({ width: 640, height: 480 });
    expect(scaledSize(320, 240)).toEqual({ width: 320, height: 240 });
    expect(scaledSize(1280, 720)).toEqual({ width: 640, height: 360 });
    expect(scaledSize(720, 1280)).toEqual({ width: 360, height: 640 });
  });
});

describe('fitJpeg: at most 100 KB', () => {
  it('takes the first quality that fits', async () => {
    const encode = vi.fn(async (quality: number) => blobOf(quality > 0.6 ? 150_000 : 80_000));
    const photo = await fitJpeg(encode);
    expect(photo?.size).toBe(80_000);
    expect(encode.mock.calls.map(([quality]) => quality)).toEqual([0.8, 0.6]);
  });

  it('gives up when even the lowest quality is too heavy, or the browser cannot encode', async () => {
    expect(await fitJpeg(async () => blobOf(200_000))).toBeNull();
    expect(await fitJpeg(async () => null)).toBeNull();
  });
});

describe('EvidenceSender (US-39)', () => {
  const event = { attemptId: 'bai1', type: '01' as const, at: '2026-12-01T01:00:00.000Z' };

  function sender(answer: unknown) {
    const request = vi.fn(async () => answer);
    const upload = vi.fn(async () => undefined);
    return { request, upload, sender: new EvidenceSender({ request, upload }) };
  }

  it('sends the event, then the photo for the violation the server named', async () => {
    const { sender: evidence, request, upload } = sender({ kept: true, violationId: 'vp1' });
    const photo = blobOf(10);
    expect(await evidence.report(event, () => Promise.resolve(photo))).toBe('vp1');
    expect(request).toHaveBeenCalledWith('proctor:event', event);
    expect(upload).toHaveBeenCalledWith('bai1', 'vp1', photo);
  });

  it('sends one photo per violation, even when several events go into it', async () => {
    const { sender: evidence, upload } = sender({ kept: true, violationId: 'vp1' });
    await evidence.report(event, () => Promise.resolve(blobOf(10)));
    await evidence.report({ ...event, type: '04' }, () => Promise.resolve(blobOf(10)));
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('sends no photo for a dropped event, without a camera, or when none could be taken', async () => {
    const dropped = sender({ kept: false });
    await dropped.sender.report(event, () => Promise.resolve(blobOf(10)));
    expect(dropped.upload).not.toHaveBeenCalled();

    const kept = sender({ kept: true, violationId: 'vp1' });
    await kept.sender.report(event, null);
    await kept.sender.report(event, () => Promise.resolve(null));
    expect(kept.upload).not.toHaveBeenCalled();
  });

  it('tries again with the next event of the violation when an upload failed', async () => {
    const { sender: evidence, upload } = sender({ kept: true, violationId: 'vp1' });
    upload.mockRejectedValueOnce(new Error('offline'));
    await evidence.report(event, () => Promise.resolve(blobOf(10)));
    await evidence.report(event, () => Promise.resolve(blobOf(10)));
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('does not send again what the server refused (already one, too late, not allowed)', async () => {
    const { sender: evidence, upload } = sender({ kept: true, violationId: 'vp1' });
    upload.mockRejectedValueOnce(new EvidenceUploadError(409));
    await evidence.report(event, () => Promise.resolve(blobOf(10)));
    await evidence.report(event, () => Promise.resolve(blobOf(10)));
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('encodes the photo only when the violation still needs one', async () => {
    const { sender: evidence } = sender({ kept: true, violationId: 'vp1' });
    const encode = vi.fn(() => Promise.resolve(blobOf(10)));
    await evidence.report(event, encode);
    await evidence.report(event, encode);
    expect(encode).toHaveBeenCalledTimes(1);
    const dropped = sender({ kept: false });
    const unused = vi.fn(() => Promise.resolve(blobOf(10)));
    await dropped.sender.report(event, unused);
    expect(unused).not.toHaveBeenCalled();
  });

  it('never throws when the server does not answer', async () => {
    const request = vi.fn(async () => {
      throw new Error('timeout');
    });
    const upload = vi.fn(async () => undefined);
    const evidence = new EvidenceSender({ request, upload });
    expect(await evidence.report(event, () => Promise.resolve(blobOf(10)))).toBeNull();
    expect(upload).not.toHaveBeenCalled();
  });
});
