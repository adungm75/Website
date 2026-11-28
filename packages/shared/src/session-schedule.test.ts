import { describe, expect, it } from 'vitest';
import {
  getSessionState,
  scheduleSchema,
  SessionSchedule,
  type ScheduleTimes,
} from './session-schedule';

const at = (time: string) => new Date(`2026-12-01T${time}:00.000Z`);
const minutes = (date: Date, n: number) => new Date(date.getTime() + n * 60_000);

/** Assigned 07:00, opens 08:00, closes 09:00, 45 minutes per attempt. */
const SESSION: ScheduleTimes = {
  assignAt: at('07:00'),
  openAt: at('08:00'),
  closeAt: at('09:00'),
  durationMinutes: 45,
  lateFullTime: true,
  cancelledAt: null,
};
const RUNNING = { activeAttempts: 2, maxExtraMinutes: 0 };

describe('getSessionState (US-21 criterion 1)', () => {
  it('walks through the states as the server clock passes each time', () => {
    const state = (time: Date) => getSessionState(SESSION, time, RUNNING);
    expect(state(at('06:59'))).toBe('chua_giao');
    expect(state(at('07:00'))).toBe('da_giao');
    expect(state(minutes(at('08:00'), -0.001))).toBe('da_giao');
    expect(state(at('08:00'))).toBe('dang_mo');
    expect(state(at('08:59'))).toBe('dang_mo');
    expect(state(at('09:00'))).toBe('dong_vao_thi');
    // An attempt started just before 09:00 runs until 09:45 at the latest.
    expect(state(at('09:44'))).toBe('dong_vao_thi');
    expect(state(at('09:45'))).toBe('da_ket_thuc');
  });

  it('is assigned from the start when it has no assign time', () => {
    expect(getSessionState({ ...SESSION, assignAt: null }, at('06:00'), RUNNING)).toBe('da_giao');
  });

  it('is cancelled from any state once it has a cancel time', () => {
    const cancelled = { ...SESSION, cancelledAt: at('06:00') };
    for (const time of ['05:00', '07:30', '08:30', '09:30', '12:00']) {
      expect(getSessionState(cancelled, at(time), RUNNING)).toBe('da_huy');
    }
  });

  it('waits for the extra minutes given to a learner before it ends', () => {
    const extra = { activeAttempts: 1, maxExtraMinutes: 10 };
    expect(getSessionState(SESSION, at('09:50'), extra)).toBe('dong_vao_thi');
    expect(getSessionState(SESSION, at('09:55'), extra)).toBe('da_ket_thuc');
  });
});

describe('getSessionState · ends early (US-21 criterion 5)', () => {
  it('has ended once it is closed and no attempt is still in progress', () => {
    const none = { activeAttempts: 0, maxExtraMinutes: 0 };
    expect(getSessionState(SESSION, at('09:00'), none)).toBe('da_ket_thuc');
    expect(getSessionState(SESSION, at('09:10'), none)).toBe('da_ket_thuc');
    // Before closing, no attempt in progress does not end it: learners can still start.
    expect(getSessionState(SESSION, at('08:30'), none)).toBe('dang_mo');
  });
});

describe('SessionSchedule.deadline (US-21 criteria 2 and 3)', () => {
  it('gives the full duration to anyone who starts while it is open, when late starts keep it', () => {
    const schedule = new SessionSchedule(SESSION);
    expect(schedule.deadline(at('08:00'))).toEqual(at('08:45'));
    expect(schedule.deadline(at('08:50'))).toEqual(at('09:35'));
  });

  it('cuts a late start at the close time when late starts do not keep the full duration', () => {
    const schedule = new SessionSchedule({ ...SESSION, lateFullTime: false });
    expect(schedule.deadline(at('08:00'))).toEqual(at('08:45'));
    expect(schedule.deadline(at('08:30'))).toEqual(at('09:00'));
    expect(schedule.deadline(at('08:50'))).toEqual(at('09:00'));
  });

  it('adds the extra minutes given to one learner', () => {
    expect(new SessionSchedule(SESSION).deadline(at('08:50'), 5)).toEqual(at('09:40'));
    const cut = new SessionSchedule({ ...SESSION, lateFullTime: false });
    expect(cut.deadline(at('08:50'), 5)).toEqual(at('09:05'));
  });

  it('ends at the close time plus the extra minutes when late starts are cut', () => {
    const cut = { ...SESSION, lateFullTime: false };
    expect(new SessionSchedule(cut).end(0)).toEqual(at('09:00'));
    expect(getSessionState(cut, at('09:00'), RUNNING)).toBe('da_ket_thuc');
    expect(new SessionSchedule(cut).end(5)).toEqual(at('09:05'));
    expect(new SessionSchedule(SESSION).end(5)).toEqual(at('09:50'));
  });
});

describe('scheduleSchema (US-21 criterion 4)', () => {
  const input = {
    assignAt: '2026-12-01T07:00:00.000Z',
    openAt: '2026-12-01T08:00:00.000Z',
    closeAt: '2026-12-01T09:00:00.000Z',
    durationMinutes: 45,
    lateFullTime: true,
  };
  const issues = (value: unknown) => {
    const result = scheduleSchema.safeParse(value);
    return result.success
      ? []
      : result.error.issues.map((issue) => [issue.path.join('.'), issue.message]);
  };

  it('accepts a schedule in order, and an immediate assignment', () => {
    expect(issues(input)).toEqual([]);
    expect(issues({ ...input, assignAt: null })).toEqual([]);
    expect(issues({ ...input, assignAt: input.openAt })).toEqual([]);
    expect(scheduleSchema.parse(input).openAt).toEqual(at('08:00'));
  });

  it('refuses an assign time after the open time', () => {
    expect(issues({ ...input, assignAt: '2026-12-01T08:01:00.000Z' })).toEqual([
      ['assignAt', 'Giờ giao không được sau giờ mở.'],
    ]);
  });

  it('refuses an open time that is not before the close time', () => {
    for (const closeAt of [input.openAt, '2026-12-01T07:59:00.000Z']) {
      expect(issues({ ...input, closeAt })).toEqual([['closeAt', 'Giờ đóng phải sau giờ mở.']]);
    }
  });

  it('refuses a duration that is not a whole number of minutes above 0', () => {
    for (const durationMinutes of [0, -5, 1.5]) {
      expect(issues({ ...input, durationMinutes })[0]?.[0]).toBe('durationMinutes');
    }
    expect(issues({ ...input, durationMinutes: 0 })[0]?.[1]).toBe(
      'Thời lượng phải lớn hơn 0 phút.',
    );
  });

  it('refuses times that are not dates, or not tied to a timezone', () => {
    for (const openAt of ['mai', null, 0, true, '2026-12-01T08:00']) {
      expect(issues({ ...input, openAt })[0]).toEqual(['openAt', 'Giờ mở không hợp lệ.']);
    }
    expect(issues({ ...input, openAt: '2026-12-01T15:00:00+07:00' })).toEqual([]);
  });

  it('assigns at once when the assign time is left out', () => {
    const withoutAssign: Partial<typeof input> = { ...input };
    delete withoutAssign.assignAt;
    expect(scheduleSchema.parse(withoutAssign).assignAt).toBeNull();
  });

  it('says why a duration is refused', () => {
    expect(issues({ ...input, durationMinutes: 1.5 })[0]?.[1]).toBe(
      'Thời lượng tính bằng số phút nguyên.',
    );
    expect(issues({ ...input, durationMinutes: '45' })[0]?.[1]).toBe('Thời lượng phải là một số.');
    expect(issues({ ...input, durationMinutes: 24 * 60 + 1 })[0]?.[1]).toBe(
      'Thời lượng tối đa 24 giờ.',
    );
  });
});
