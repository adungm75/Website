import { describe, expect, it } from 'vitest';
import {
  browserTypesOf,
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

describe('the event and heartbeat messages', () => {
  it('accepts a browser event of a known type', () => {
    expect(
      proctorEventSchema.parse({ attemptId: 'a1', type: '04', at: at(0).toISOString() }),
    ).toEqual({ attemptId: 'a1', type: '04', at: at(0).toISOString() });
  });

  it('refuses a camera type, type 06 and an unknown type, which the browser never sends', () => {
    for (const type of ['01', '06', '11', 4]) {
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
