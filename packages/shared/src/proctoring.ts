import { z } from 'zod';
import type { Device } from './attempts';
import { VIOLATION_TYPES, type SessionConfig } from './sessions';

/** Section 8.7: `heartbeat_giay` and `mat_tin_hieu_giay` of CAU_HINH_GIAM_SAT. */
export const HEARTBEAT_SECONDS = 10;
export const SIGNAL_LOST_SECONDS = 30;

/** The violation types a browser detects by itself; 01 to 03 and 11 come from the camera. */
export const BROWSER_TYPES = ['04', '05', '07', '08', '09', '10'] as const;
export type BrowserType = (typeof BROWSER_TYPES)[number];

/**
 * What a browser can report on each device (section 8.7). On a phone a switched tab and a
 * switched app both hide the page, so both are 05; there is no window focus, mouse or
 * PrintScreen. Full screen can be left on Android (iPhone has none, so nothing comes).
 */
export function browserTypesOf(device: Device): readonly BrowserType[] {
  return device === 'dien_thoai' ? ['05', '10'] : BROWSER_TYPES;
}

/** The violation types the camera detects (section 8.9, US-38). */
export const CAMERA_TYPES = ['01', '02', '03', '11'] as const;
export type CameraType = (typeof CAMERA_TYPES)[number];

/** Every type a page may report: never 06 (US-32). */
export const PROCTOR_TYPES = [...CAMERA_TYPES, ...BROWSER_TYPES] as const;
export type ProctorType = (typeof PROCTOR_TYPES)[number];

/** A turned head (03) is told only on a computer: a phone is held, and turns with the head. */
export function cameraTypesOf(device: Device): readonly CameraType[] {
  return device === 'dien_thoai' ? ['01', '02', '11'] : CAMERA_TYPES;
}

/**
 * Whether the camera runs for an attempt on this device. `bat_buoc_may_tinh` requires it on a
 * computer and leaves it to the learner on a phone (section 8.9: "điện thoại (nếu bật camera)").
 */
export type CameraUse = 'off' | 'optional' | 'required';
export function cameraUseOf(
  proctoring: Pick<SessionConfig['proctoring'], 'enabled' | 'camera'>,
  device: Device,
): CameraUse {
  if (!proctoring.enabled || proctoring.camera === 'tat') return 'off';
  if (proctoring.camera === 'bat_buoc_may_tinh' && device === 'may_tinh') return 'required';
  return 'optional';
}

/** Frames looked at each second (section 8.9): fewer on a phone, to spare its battery. */
export const CAMERA_FPS: Record<Device, number> = { may_tinh: 5, dien_thoai: 2 };

/** US-38 criterion 1. */
export const CAMERA_LIMITS = {
  /** 01: no face for more than this. */
  noFaceMs: 3000,
  /** 02: two faces or more for at least this. */
  manyFacesMs: 1000,
  /** 03: head turned past `turnDegrees` for more than this. */
  turnedMs: 3000,
  turnDegrees: 35,
} as const;

/**
 * `proctor:event` (section 9.2). The browser says only what happened: whether it counts, and
 * at which level, is for the server alone (US-32 criterion 4), so nothing else is accepted.
 * `at` is the device's time, kept for the record; the server dates the event by its own clock.
 */
export const proctorEventSchema = z
  .object({
    attemptId: z.string().min(1).max(64),
    tab: z.string().max(64).optional(),
    type: z.enum(PROCTOR_TYPES),
    at: z.iso.datetime(),
    details: z.record(z.string().max(32), z.string().max(200)).optional(),
  })
  .strict()
  .refine((event) => Object.keys(event.details ?? {}).length <= 8, 'Quá nhiều chi tiết.');
export type ProctorEvent = z.infer<typeof proctorEventSchema>;

/** The answer to `proctor:event`: whether it was kept, and the violation it went into. */
export const proctorAckSchema = z.object({
  kept: z.boolean(),
  violationId: z.string().optional(),
});
export type ProctorAck = z.infer<typeof proctorAckSchema>;

/** Evidence photos (US-39, section 8.9): one JPEG per violation. */
export const EVIDENCE_MAX_BYTES = 100 * 1024;
export const EVIDENCE_MAX_SIDE = 640;
/** How long after the violation its photo is still taken. */
export const EVIDENCE_UPLOAD_SECONDS = 120;
/** How long a link to a photo works (section 8.10). */
export const EVIDENCE_LINK_MINUTES = 10;

/** `GET /api/evidence/:vid`. */
export const evidenceLinkSchema = z.object({ url: z.string(), expiresAt: z.iso.datetime() });
export type EvidenceLink = z.infer<typeof evidenceLinkSchema>;

/** `attempt:violation` (server → learner): a violation that has just started to count. */
export const violationNoticeSchema = z.object({
  attemptId: z.string(),
  violationId: z.string(),
  type: z.enum(VIOLATION_TYPES),
  /** 1 reminder, 2 warning, 3 red alert, 4 stopped (section 8.8). */
  level: z.number().int().min(1).max(4),
  /** `so_vi_pham` now, 0..3. */
  count: z.number().int().min(0).max(3),
  reason: z.string(),
  at: z.iso.datetime(),
});
export type ViolationNotice = z.infer<typeof violationNoticeSchema>;

/** `attempt:updated` (server → learner): the attempt changed outside the page. */
export const attemptUpdatedSchema = z.object({
  attemptId: z.string(),
  status: z.enum(['dang_lam', 'da_nop', 'bi_dung']),
  count: z.number().int().min(0).max(3),
  deadlineAt: z.iso.datetime().optional(),
});
export type AttemptUpdated = z.infer<typeof attemptUpdatedSchema>;

/** `GET /api/attempts/:id/violations`: the learner's own counted violations, oldest first. */
export const attemptViolationsSchema = z.object({
  violations: z.array(
    z.object({
      id: z.string(),
      type: z.enum(VIOLATION_TYPES),
      level: z.number().int().min(1).max(4),
      reason: z.string(),
      at: z.iso.datetime(),
      /** A photo was taken (US-39); `GET /api/evidence/:id` gives a link to it. */
      hasEvidence: z.boolean(),
    }),
  ),
});
export type AttemptViolations = z.infer<typeof attemptViolationsSchema>;

/**
 * `attempt:heartbeat`, every HEARTBEAT_SECONDS while the exam page is open; with the camera's
 * state when the session uses it (section 9.2).
 */
export const heartbeatSchema = z.object({
  attemptId: z.string().min(1).max(64),
  tab: z.string().max(64).optional(),
  cameraOn: z.boolean().optional(),
  faces: z.number().int().min(0).max(20).optional(),
});

/** No heartbeat for more than SIGNAL_LOST_SECONDS, counting from the start before the first. */
export function signalLost(
  attempt: { lastHeartbeatAt: Date | null; startedAt: Date },
  now: Date,
): boolean {
  const since = attempt.lastHeartbeatAt ?? attempt.startedAt;
  return now.getTime() - since.getTime() > SIGNAL_LOST_SECONDS * 1000;
}

/** `POST /api/violations/:id/dismiss` (US-36). */
export const dismissViolationSchema = z.object({
  reason: z.string().trim().max(500, 'Lý do tối đa 500 ký tự.').optional(),
});

const minutes = (min: number) =>
  z
    .number({ error: 'Số phút phải là một số.' })
    .int('Số phút phải là số nguyên.')
    .min(min, `Số phút phải từ ${min} trở lên.`)
    .max(120, 'Cộng thêm tối đa 120 phút mỗi lần.');

/** `POST /api/attempts/:id/reopen`: only a stopped attempt; extra minutes optional. */
export const reopenAttemptSchema = z.object({ extraMinutes: minutes(0).default(0) });

/** `POST /api/attempts/:id/extra-time`: an attempt in progress. */
export const extraTimeSchema = z.object({ minutes: minutes(1) });

/** The answer of the three teacher actions: the attempt as it is now. */
export const attemptActionResultSchema = z.object({
  attemptId: z.string(),
  status: z.enum(['dang_lam', 'da_nop', 'bi_dung']),
  count: z.number().int().min(0).max(3),
  deadlineAt: z.iso.datetime(),
});
export type AttemptActionResult = z.infer<typeof attemptActionResultSchema>;
