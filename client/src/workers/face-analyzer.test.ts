import type { BoundingBox, Detection } from '@mediapipe/tasks-vision';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CameraRules } from '@/features/attempt/camera/camera-rules';
import { countFaces, detectPhone } from './face-analyzer';

const box = (originX: number, originY: number, width: number, height: number): BoundingBox => ({
  originX,
  originY,
  width,
  height,
  angle: 0,
});
const phone = box(260, 200, 100, 170);
const learner = box(170, 130, 130, 130);
const other = box(420, 180, 100, 100);
const lenses = box(275, 210, 45, 45);
const frame = { width: 640, height: 480 } as ImageBitmap;
const detection = (boundingBox: BoundingBox, score = 0.9): Detection => ({
  boundingBox,
  categories: [{ score, index: 0, categoryName: '', displayName: '' }],
  keypoints: [],
});

afterEach(() => vi.unstubAllGlobals());

describe('phone and face detections in the same frame', () => {
  it('reports only 11 when the extra face is on the phone, even if the phone overlaps the learner', () => {
    const faces = countFaces([detection(learner), detection(lenses)], phone);
    expect(faces).toBe(1);
    const rules = new CameraRules('may_tinh');
    const events = [0, 500, 1000, 1500, 2000, 2500, 3000].flatMap((at) =>
      rules.observe({ faces, yaw: 0, phone: true }, at),
    );
    expect(events).toEqual(['11']);
  });

  it('keeps two separate faces and leaves the face count alone without a phone', () => {
    const people = [detection(learner), detection(other)];
    expect(countFaces(people, phone)).toBe(2);
    expect(countFaces([...people, detection(lenses)], phone)).toBe(2);
    expect(countFaces(people, undefined)).toBe(2);
    expect(countFaces([], phone)).toBe(0);
  });

  it('uses a confident phone directly and skips a second pass on empty frames', () => {
    const detect = vi
      .fn()
      .mockReturnValueOnce({ detections: [detection(phone)] })
      .mockReturnValueOnce({ detections: [] });
    expect(detectPhone({ detect }, frame)).toEqual(phone);
    expect(detectPhone({ detect }, frame)).toBeUndefined();
    expect(detect).toHaveBeenCalledTimes(2);
  });

  it('requires confirmation on a closer view and maps it back to the camera frame', () => {
    const drawImage = vi.fn();
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return { drawImage };
        }
      },
    );
    const weak = { detections: [detection(phone, 0.3)] };
    const detect = vi
      .fn()
      .mockReturnValueOnce(weak)
      .mockReturnValueOnce(weak)
      .mockReturnValueOnce(weak)
      .mockReturnValueOnce({ detections: [detection(box(190, 200, 100, 170))] });
    expect(detectPhone({ detect }, frame)).toBeUndefined();
    expect(detectPhone({ detect }, frame)).toEqual(phone);
    expect(drawImage).toHaveBeenCalledWith(frame, 70, 0, 480, 480, 0, 0, 480, 480);
  });
});
