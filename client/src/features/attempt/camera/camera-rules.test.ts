import { describe, expect, it } from 'vitest';
import { CameraRules, type FaceReading } from './camera-rules';

/** Feeds the same reading every `step` ms from `from` to `to` (inclusive); returns what fired. */
function feed(
  rules: CameraRules,
  reading: FaceReading,
  from: number,
  to: number,
  step = 200,
): { at: number; type: string }[] {
  const fired: { at: number; type: string }[] = [];
  for (let at = from; at <= to; at += step) {
    for (const type of rules.observe(reading, at)) fired.push({ at, type });
  }
  return fired;
}

const none: FaceReading = { faces: 0, yaw: null };
const one: FaceReading = { faces: 1, yaw: 0 };
const two: FaceReading = { faces: 2, yaw: 0 };
const turned = (yaw: number): FaceReading => ({ faces: 1, yaw });

describe("the session's thresholds (Q3, US-51)", () => {
  it('uses the absence time and the head angle the administrator set', () => {
    const rules = new CameraRules('may_tinh', { noFaceSeconds: 5, turnDegrees: 45 });
    expect(feed(rules, none, 0, 5000)).toEqual([]);
    expect(feed(rules, none, 5200, 5400)).toEqual([{ at: 5200, type: '01' }]);

    const turning = new CameraRules('may_tinh', { noFaceSeconds: 5, turnDegrees: 45 });
    // 40° is past the 35° of section 8.9 but not past 45°.
    expect(feed(turning, turned(40), 0, 6000)).toEqual([]);
    expect(feed(turning, turned(50), 6200, 9600)).toEqual([{ at: 9400, type: '03' }]);
  });
});

describe('01 · no face for more than 3 seconds (US-38 criterion 1)', () => {
  it('fires once, just after 3 seconds without a face', () => {
    const rules = new CameraRules('may_tinh');
    expect(feed(rules, none, 0, 3000)).toEqual([]);
    expect(feed(rules, none, 3200, 10_000)).toEqual([{ at: 3200, type: '01' }]);
  });

  it('fires again only after a face came back', () => {
    const rules = new CameraRules('may_tinh');
    feed(rules, none, 0, 4000);
    expect(feed(rules, one, 4200, 4400)).toEqual([]);
    expect(feed(rules, none, 4600, 7600)).toEqual([]);
    expect(feed(rules, none, 7800, 8000)).toEqual([{ at: 7800, type: '01' }]);
  });

  it('a face in between starts the 3 seconds over', () => {
    const rules = new CameraRules('may_tinh');
    feed(rules, none, 0, 2800);
    feed(rules, one, 3000, 3000);
    expect(feed(rules, none, 3200, 6200)).toEqual([]);
    expect(feed(rules, none, 6400, 6400)).toEqual([{ at: 6400, type: '01' }]);
  });

  it('works at the phone’s slower pace', () => {
    const rules = new CameraRules('dien_thoai');
    expect(feed(rules, none, 0, 4000, 500)).toEqual([{ at: 3500, type: '01' }]);
  });
});

describe('02 · two or more faces for at least 1 second', () => {
  it('fires at 1 second, once while it lasts', () => {
    const rules = new CameraRules('may_tinh');
    expect(feed(rules, two, 0, 800)).toEqual([]);
    expect(feed(rules, two, 1000, 5000)).toEqual([{ at: 1000, type: '02' }]);
  });

  it('a single frame with one face starts it over, and three faces count as well', () => {
    const rules = new CameraRules('may_tinh');
    feed(rules, two, 0, 800);
    feed(rules, one, 1000, 1000);
    expect(feed(rules, { faces: 3, yaw: 0 }, 1200, 2000)).toEqual([]);
    expect(feed(rules, two, 2200, 2200)).toEqual([{ at: 2200, type: '02' }]);
  });

  it('is reported on a phone too', () => {
    const rules = new CameraRules('dien_thoai');
    expect(feed(rules, two, 0, 1500, 500)).toEqual([{ at: 1000, type: '02' }]);
  });
});

describe('03 · head turned more than 35° for more than 3 seconds, computer only', () => {
  it('fires just after 3 seconds, either side', () => {
    for (const yaw of [40, -40]) {
      const rules = new CameraRules('may_tinh');
      expect(feed(rules, turned(yaw), 0, 3000)).toEqual([]);
      expect(feed(rules, turned(yaw), 3200, 6000)).toEqual([{ at: 3200, type: '03' }]);
    }
  });

  it('35° itself is not turned away', () => {
    const rules = new CameraRules('may_tinh');
    expect(feed(rules, turned(35), 0, 6000)).toEqual([]);
  });

  it('looking back, or an unknown pose, starts it over', () => {
    const rules = new CameraRules('may_tinh');
    feed(rules, turned(50), 0, 2800);
    feed(rules, turned(10), 3000, 3000);
    feed(rules, turned(50), 3200, 5000);
    feed(rules, { faces: 1, yaw: null }, 5200, 5200);
    expect(feed(rules, turned(50), 5400, 8400)).toEqual([]);
    expect(feed(rules, turned(50), 8600, 8600)).toEqual([{ at: 8600, type: '03' }]);
  });

  it('is never reported on a phone', () => {
    const rules = new CameraRules('dien_thoai');
    expect(feed(rules, turned(80), 0, 10_000, 500)).toEqual([]);
  });
});

describe('gaps between frames', () => {
  it('a pause of more than 2 seconds (hidden page, busy device) starts every timer over', () => {
    const rules = new CameraRules('may_tinh');
    feed(rules, none, 0, 2000);
    expect(feed(rules, none, 5000, 7000)).toEqual([]);
    expect(feed(rules, none, 7200, 8200)).toEqual([{ at: 8200, type: '01' }]);
  });

  it('reset() forgets everything', () => {
    const rules = new CameraRules('may_tinh');
    feed(rules, two, 0, 800);
    rules.reset();
    expect(feed(rules, two, 1000, 1800)).toEqual([]);
  });
});

it('reports a visible phone once after sustained readings and resets on absence', () => {
  const rules = new CameraRules('dien_thoai');
  const reading = { faces: 1, yaw: null, phone: true };
  expect(feed(rules, reading, 0, 5000, 500)).toEqual([{ at: 2500, type: '11' }]);
  rules.observe({ ...reading, phone: false }, 5500);
  expect(feed(rules, reading, 6000, 7500, 500)).toEqual([]);
});
