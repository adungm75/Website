import { describe, expect, it } from 'vitest';
import { yawDegrees } from './head-pose';

const rad = (deg: number) => (deg * Math.PI) / 180;

/** A 4 × 4 transform, column-major as MediaPipe gives it, of a head turned by yaw, then pitch. */
function pose(yaw: number, pitch = 0): number[] {
  const [cy, sy, cp, sp] = [
    Math.cos(rad(yaw)),
    Math.sin(rad(yaw)),
    Math.cos(rad(pitch)),
    Math.sin(rad(pitch)),
  ];
  // R = Ry(yaw) · Rx(pitch)
  const r = [
    [cy, sy * sp, sy * cp],
    [0, cp, -sp],
    [-sy, cy * sp, cy * cp],
  ];
  const data = new Array<number>(16).fill(0);
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 3; col++) data[col * 4 + row] = r[row]![col]!;
  data[15] = 1;
  data[14] = -40; // translation, ignored
  return data;
}

describe('yawDegrees: how far the head is turned left or right', () => {
  it('is 0 looking straight at the camera', () => {
    expect(yawDegrees(pose(0))).toBeCloseTo(0);
  });

  it('reads the turn either side', () => {
    expect(yawDegrees(pose(40))).toBeCloseTo(40);
    expect(yawDegrees(pose(-40))).toBeCloseTo(-40);
  });

  it('is not moved by nodding up or down', () => {
    expect(yawDegrees(pose(40, 25))).toBeCloseTo(40);
    expect(yawDegrees(pose(0, -30))).toBeCloseTo(0);
  });

  it('is null for a matrix it cannot read', () => {
    expect(yawDegrees([])).toBeNull();
    expect(yawDegrees(new Array<number>(16).fill(Number.NaN))).toBeNull();
  });
});
