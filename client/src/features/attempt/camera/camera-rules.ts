import {
  CAMERA_LIMITS,
  cameraTypesOf,
  type CameraThresholds,
  type CameraType,
  type Device,
} from '@app/shared';

/** What the worker saw in one frame: faces, head turn and an optional phone detection. */
export interface FaceReading {
  phone?: boolean;
  faces: number;
  /** Left or right turn of the main face; null when no face or the pose could not be read. */
  yaw: number | null;
}

/** Frames further apart than this do not make one stretch of time (hidden page, busy device). */
const MAX_GAP_MS = 2000;

/** One condition that must hold without a break for some time before it is reported once. */
class Stretch {
  private since: number | null = null;
  private reported = false;

  constructor(
    private readonly type: CameraType,
    private readonly holdMs: number,
    /** `>` the time (more than 3 seconds) or `>=` it (at least 1 second). */
    private readonly strictly: boolean,
  ) {}

  /** @returns the type when the condition has now held long enough, once per stretch. */
  step(holds: boolean, at: number): CameraType | null {
    if (!holds) {
      this.reset();
      return null;
    }
    this.since ??= at;
    const held = at - this.since;
    if (this.reported || (this.strictly ? held <= this.holdMs : held < this.holdMs)) return null;
    this.reported = true;
    return this.type;
  }

  get active(): boolean {
    return this.reported;
  }

  reset(): void {
    this.since = null;
    this.reported = false;
  }
}

/**
 * Turns the camera's readings into the violations of US-38 criterion 1: no face for more than
 * 3 seconds (01), two faces or more for at least 1 second (02), a head turned past 35° for more
 * than 3 seconds (03, computer only), or a phone for at least 2.5 seconds (11).
 * Each is reported once, and again only after the condition
 * ended. Pure: the time comes with each reading, so tests run without a clock.
 */
export class CameraRules {
  private readonly phone = new Stretch('11', 2500, false);
  private readonly noFace: Stretch;
  private readonly manyFaces = new Stretch('02', CAMERA_LIMITS.manyFacesMs, false);
  private readonly turned = new Stretch('03', CAMERA_LIMITS.turnedMs, true);
  private readonly types: ReadonlySet<CameraType>;
  private readonly turnDegrees: number;
  private lastAt: number | null = null;

  /** @param thresholds the session's (Q3, US-51); section 8.9 without them. */
  constructor(device: Device, thresholds?: CameraThresholds) {
    this.types = new Set(cameraTypesOf(device));
    this.noFace = new Stretch(
      '01',
      thresholds ? thresholds.noFaceSeconds * 1000 : CAMERA_LIMITS.noFaceMs,
      true,
    );
    this.turnDegrees = thresholds?.turnDegrees ?? CAMERA_LIMITS.turnDegrees;
  }

  get phoneVisible(): boolean {
    return this.phone.active;
  }

  /** @param at milliseconds on a steady clock (`performance.now()`). */
  observe(reading: FaceReading, at: number): CameraType[] {
    if (this.lastAt !== null && at - this.lastAt > MAX_GAP_MS) this.reset();
    this.lastAt = at;
    const yaw = reading.faces >= 1 ? reading.yaw : null;
    const fired = [
      this.phone.step(reading.phone === true, at),
      this.noFace.step(reading.faces === 0, at),
      this.manyFaces.step(reading.faces >= 2, at),
      this.turned.step(yaw !== null && Math.abs(yaw) > this.turnDegrees, at),
    ];
    return fired.filter((type): type is CameraType => type !== null && this.types.has(type));
  }

  reset(): void {
    this.phone.reset();
    this.noFace.reset();
    this.manyFaces.reset();
    this.turned.reset();
    this.lastAt = null;
  }
}
