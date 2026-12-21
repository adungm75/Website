import { describe, expect, it } from 'vitest';
import {
  browserTypesOf,
  cameraTypesOf,
  cameraUseOf,
  heartbeatSchema,
  proctorEventSchema,
  signalLost,
  SIGNAL_LOST_SECONDS,
} from './proctoring';

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 1, 1, 0, seconds));

describe('what the browser reports on each device (US-31, section 8.7)', () => {
  it('a computer reports tabs, leaving, focus, the mouse, PrintScreen and full screen', () => {
    expect(browserTypesOf('may_tinh')).toEqual(['04', '05', '07', '08', '09', '10']);
  });

  it('a phone reports only a hidden page, as 05, and leaving full screen on Android', () => {
    expect(browserTypesOf('dien_thoai')).toEqual(['05', '10']);
  });
});

describe('what the camera reports on each device (US-38 criterion 1)', () => {
  it('a computer reports no face, several faces and a turned head', () => {
    expect(cameraTypesOf('may_tinh')).toEqual(['01', '02', '03', '11']);
  });

  it('a phone does not report a turned head (computer only)', () => {
    expect(cameraTypesOf('dien_thoai')).toEqual(['01', '02', '11']);
  });
});

describe('cameraUseOf: whether the camera runs on this device (US-38)', () => {
  const on = (camera: 'tat' | 'tuy_chon' | 'bat_buoc_may_tinh') => ({ enabled: true, camera });

  it('is off when the session does not proctor or turns the camera off', () => {
    expect(cameraUseOf({ enabled: false, camera: 'bat_buoc_may_tinh' }, 'may_tinh')).toBe('off');
    expect(cameraUseOf(on('tat'), 'may_tinh')).toBe('off');
    expect(cameraUseOf(on('tat'), 'dien_thoai')).toBe('off');
  });

  it('is optional when the session leaves it to the learner', () => {
    expect(cameraUseOf(on('tuy_chon'), 'may_tinh')).toBe('optional');
    expect(cameraUseOf(on('tuy_chon'), 'dien_thoai')).toBe('optional');
  });

  it('is required on a computer only; a phone may still turn it on', () => {
    expect(cameraUseOf(on('bat_buoc_may_tinh'), 'may_tinh')).toBe('required');
    expect(cameraUseOf(on('bat_buoc_may_tinh'), 'dien_thoai')).toBe('optional');
  });
});

describe('the event and heartbeat messages', () => {
  it('accepts a browser event of a known type', () => {
    expect(
      proctorEventSchema.parse({ attemptId: 'a1', type: '04', at: at(0).toISOString() }),
    ).toEqual({ attemptId: 'a1', type: '04', at: at(0).toISOString() });
  });

  it('accepts the camera types 01 to 03 (US-38)', () => {
    for (const type of ['01', '02', '03']) {
      expect(
        proctorEventSchema.safeParse({ attemptId: 'a1', type, at: at(0).toISOString() }).success,
      ).toBe(true);
    }
  });

  it('refuses type 06 and an unknown type, which the page never sends', () => {
    for (const type of ['06', '99', 4]) {
      expect(
        proctorEventSchema.safeParse({ attemptId: 'a1', type, at: at(0).toISOString() }),
      ).toMatchObject({ success: false });
    }
  });

  it('refuses a made-up count or level, and oversized details', () => {
    const base = { attemptId: 'a1', type: '04', at: at(0).toISOString() };
    expect(proctorEventSchema.safeParse({ ...base, count: 0 }).success).toBe(false);
    expect(
      proctorEventSchema.safeParse({ ...base, details: { key: 'x'.repeat(300) } }).success,
    ).toBe(false);
    expect(proctorEventSchema.safeParse({ ...base, details: { key: 'PrintScreen' } }).success).toBe(
      true,
    );
  });

  it('a heartbeat names its attempt', () => {
    expect(heartbeatSchema.safeParse({ attemptId: 'a1' }).success).toBe(true);
    expect(heartbeatSchema.safeParse({}).success).toBe(false);
  });

  it('a heartbeat may say whether the camera is on and how many faces it sees (US-38)', () => {
    expect(heartbeatSchema.parse({ attemptId: 'a1', cameraOn: true, faces: 1 })).toEqual({
      attemptId: 'a1',
      cameraOn: true,
      faces: 1,
    });
    expect(heartbeatSchema.safeParse({ attemptId: 'a1', faces: -1 }).success).toBe(false);
    expect(heartbeatSchema.safeParse({ attemptId: 'a1', faces: 1.5 }).success).toBe(false);
  });
});

describe('signalLost (US-31 criterion 4)', () => {
  it('is lost only after more than 30 seconds without a heartbeat', () => {
    expect(SIGNAL_LOST_SECONDS).toBe(30);
    expect(signalLost({ lastHeartbeatAt: at(0), startedAt: at(0) }, at(30))).toBe(false);
    expect(signalLost({ lastHeartbeatAt: at(0), startedAt: at(0) }, at(31))).toBe(true);
  });

  it('counts from the start while no heartbeat has come yet', () => {
    expect(signalLost({ lastHeartbeatAt: null, startedAt: at(0) }, at(20))).toBe(false);
    expect(signalLost({ lastHeartbeatAt: null, startedAt: at(0) }, at(45))).toBe(true);
  });
});
