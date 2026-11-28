import { z } from 'zod';

/**
 * The schedule of a session (`CA_THI`, section 8.4). Its state is never stored: it follows from
 * the server clock, so nothing needs a timer to change it. Shared so that the scheduling form
 * (G7) checks and previews exactly what the server will accept.
 */

/** `chua_giao` → `da_giao` → `dang_mo` → `dong_vao_thi` → `da_ket_thuc`; or `da_huy`. */
export const SESSION_STATES = [
  'chua_giao',
  'da_giao',
  'dang_mo',
  'dong_vao_thi',
  'da_ket_thuc',
  'da_huy',
] as const;
export type SessionState = (typeof SESSION_STATES)[number];

export interface ScheduleTimes {
  /** Null: assigned as soon as it is created. */
  assignAt: Date | null;
  openAt: Date;
  /** Attempts may start before it, not at it; `end` counts from it as the latest start. */
  closeAt: Date;
  durationMinutes: number;
  /** `vao_muon_du_gio`: a late start still gets the whole duration. */
  lateFullTime: boolean;
  cancelledAt: Date | null;
}

/** What the attempts of the session say about its end. */
export interface AttemptsInProgress {
  /** Attempts still `dang_lam`. */
  activeAttempts: number;
  /** The most extra minutes given to one learner (`phut_cong_them`). */
  maxExtraMinutes: number;
}

const MINUTE = 60_000;
const addMinutes = (date: Date, minutes: number) => new Date(date.getTime() + minutes * MINUTE);

export class SessionSchedule {
  constructor(private readonly times: ScheduleTimes) {}

  /**
   * `han_nop_luc` of an attempt started at `startedAt`, computed once when it starts:
   * start + duration, cut at the close time when late starts do not keep the full duration;
   * then the learner's extra minutes.
   */
  deadline(startedAt: Date, extraMinutes = 0): Date {
    const full = addMinutes(startedAt, this.times.durationMinutes);
    const cut =
      this.times.lateFullTime || full <= this.times.closeAt ? full : new Date(this.times.closeAt);
    return addMinutes(cut, extraMinutes);
  }

  /**
   * `ket_thuc`: when the last possible attempt must be in. An attempt started at the close time
   * runs its duration, or none when late starts are cut; plus the largest extra minutes.
   */
  end(maxExtraMinutes: number): Date {
    const last = this.times.lateFullTime
      ? addMinutes(this.times.closeAt, this.times.durationMinutes)
      : this.times.closeAt;
    return addMinutes(last, maxExtraMinutes);
  }

  state(now: Date, attempts: AttemptsInProgress): SessionState {
    if (this.times.cancelledAt) return 'da_huy';
    if (this.times.assignAt && now < this.times.assignAt) return 'chua_giao';
    if (now < this.times.openAt) return 'da_giao';
    if (now < this.times.closeAt) return 'dang_mo';
    // Past the close time nobody can start; with nobody left working the session is over.
    if (attempts.activeAttempts === 0) return 'da_ket_thuc';
    return now < this.end(attempts.maxExtraMinutes) ? 'dong_vao_thi' : 'da_ket_thuc';
  }
}

/** The pure function of section 8.4. */
export function getSessionState(
  session: ScheduleTimes,
  now: Date,
  attempts: AttemptsInProgress,
): SessionState {
  return new SessionSchedule(session).state(now, attempts);
}

/**
 * A moment as a `Date` or an ISO string with its offset. A string without one would be read in
 * the timezone of whichever machine parses it, and `null` or `0` would quietly become 1970.
 */
const instant = (message: string) =>
  z
    .union([z.date({ error: message }), z.iso.datetime({ offset: true, error: message })], {
      error: message,
    })
    .pipe(z.coerce.date());

/** The time fields of a session as a form or the API sends them. */
export const scheduleFields = {
  /** Empty: assigned as soon as the session is created. */
  assignAt: instant('Giờ giao không hợp lệ.')
    .nullish()
    .transform((value) => value ?? null),
  openAt: instant('Giờ mở không hợp lệ.'),
  closeAt: instant('Giờ đóng không hợp lệ.'),
  durationMinutes: z
    .number({ error: 'Thời lượng phải là một số.' })
    .int('Thời lượng tính bằng số phút nguyên.')
    .positive('Thời lượng phải lớn hơn 0 phút.')
    .max(24 * 60, 'Thời lượng tối đa 24 giờ.'),
  lateFullTime: z.boolean().default(true),
};

/** The rules of section 6.2 between the times: assign ≤ open < close. */
export function refineSchedule(
  schedule: { assignAt: Date | null; openAt: Date; closeAt: Date },
  ctx: z.RefinementCtx,
): void {
  if (schedule.assignAt && schedule.assignAt > schedule.openAt) {
    ctx.addIssue({
      code: 'custom',
      path: ['assignAt'],
      message: 'Giờ giao không được sau giờ mở.',
    });
  }
  if (schedule.openAt >= schedule.closeAt) {
    ctx.addIssue({ code: 'custom', path: ['closeAt'], message: 'Giờ đóng phải sau giờ mở.' });
  }
}

export const scheduleSchema = z.object(scheduleFields).superRefine(refineSchedule);
export type ScheduleInput = z.input<typeof scheduleSchema>;
