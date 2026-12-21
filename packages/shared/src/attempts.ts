import { z } from 'zod';
import { questionTypeSchema } from './question.schema';
import { SESSION_STATES } from './session-schedule';
import { CAMERA_MODES, DEVICE_RULES, cameraThresholdsSchema } from './sessions';

/** `BAI_THI.thiet_bi`: decided by the server from the browser, not chosen by the learner. */
export const DEVICES = ['may_tinh', 'dien_thoai'] as const;
export type Device = (typeof DEVICES)[number];

export const ATTEMPT_STATUSES = ['dang_lam', 'da_nop', 'bi_dung'] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

/** Why the Start button is off (H3); the server refuses `start` for the same reasons. */
export const START_BLOCKS = ['chua_mo', 'da_dong', 'da_huy', 'het_luot', 'sai_thiet_bi'] as const;
export type StartBlock = (typeof START_BLOCKS)[number];

export const START_BLOCK_MESSAGES: Record<StartBlock, string> = {
  chua_mo: 'Ca thi chưa tới giờ mở.',
  da_dong: 'Đã hết giờ vào thi.',
  da_huy: 'Ca thi đã bị hủy.',
  het_luot: 'Bạn đã dùng hết số lần làm của ca thi này.',
  sai_thiet_bi: 'Ca thi này chỉ làm được trên máy tính. Hãy mở trang bằng máy tính để vào thi.',
};

/** `GET /api/sessions/:id/prepare` (H3). */
export const prepareSchema = z.object({
  session: z.object({
    id: z.string(),
    title: z.string(),
    classroomName: z.string(),
    subjectName: z.string(),
    openAt: z.iso.datetime(),
    closeAt: z.iso.datetime(),
    durationMinutes: z.number().int(),
    lateFullTime: z.boolean(),
    maxAttempts: z.number().int(),
    questionCount: z.number().int(),
    devices: z.enum(DEVICE_RULES),
    proctoring: z.object({
      enabled: z.boolean(),
      camera: z.enum(CAMERA_MODES),
      fullscreen: z.boolean(),
      phoneDetection: z.boolean().optional(),
    }),
  }),
  state: z.enum(SESSION_STATES),
  /** To count down by the server's clock, not the device's. */
  serverTime: z.iso.datetime(),
  device: z.enum(DEVICES),
  attemptsUsed: z.number().int(),
  /** An attempt in progress, to go back to after a reload. */
  activeAttemptId: z.string().nullable(),
  transferVersion: z.number().int().optional(),
  /** Null when the learner may start now (or resume). */
  blocked: z.enum(START_BLOCKS).nullable(),
  /**
   * US-40: `needed`, the learner must agree before starting (a session that proctors, no consent
   * to the current text); `cameraAllowed`, the consent in force lets the camera run;
   * `withdrawn`, the learner agreed then withdrew (the exam runs without the camera);
   * `parentNeeded`, under 16 without a parent's consent, the camera stays off (US-41);
   * `birthDateNeeded`, a high school must know the learner's age first (US-41 criterion 4).
   */
  consent: z.object({
    needed: z.boolean(),
    cameraAllowed: z.boolean(),
    withdrawn: z.boolean(),
    parentNeeded: z.boolean(),
    birthDateNeeded: z.boolean(),
  }),
});
export type PrepareView = z.infer<typeof prepareSchema>;

/** `POST /api/sessions/:id/start` */
export const startResultSchema = z.object({ attemptId: z.string(), resumed: z.boolean() });
export type StartResult = z.infer<typeof startResultSchema>;

/** `GET /api/attempts/:id`: the exam as this attempt shows it, never with answers. */
export const attemptViewSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  title: z.string(),
  classroomName: z.string(),
  attemptNo: z.number().int(),
  maxAttempts: z.number().int(),
  status: z.enum(ATTEMPT_STATUSES),
  device: z.enum(DEVICES),
  startedAt: z.iso.datetime(),
  deadlineAt: z.iso.datetime(),
  /** Set once submitted or stopped. */
  submittedAt: z.iso.datetime().nullable(),
  serverTime: z.iso.datetime(),
  violationCount: z.number().int(),
  /** What the exam page watches (US-31); counting is the server's. */
  proctoring: z.object({
    enabled: z.boolean(),
    fullscreen: z.boolean(),
    phoneDetection: z.boolean().optional(),
    /** Whether the camera runs is `cameraUseOf(proctoring, device)` (US-38). */
    camera: z.enum(CAMERA_MODES),
    /** The session's camera thresholds (US-51); without them, those of section 8.9. */
    thresholds: cameraThresholdsSchema.optional(),
  }),
  questions: z.array(
    z.object({
      id: z.string(),
      type: questionTypeSchema,
      // The shown part of the question, in the attempt's own order.
      content: z.record(z.string(), z.unknown()),
      points: z.number(),
    }),
  ),
  answers: z.array(
    z.object({
      questionId: z.string(),
      response: z.unknown(),
      savedAt: z.iso.datetime(),
      flagged: z.boolean(),
    }),
  ),
});
export type AttemptView = z.infer<typeof attemptViewSchema>;

/** Late saves are still taken this long after the deadline (network delay, section 8.5). */
export const SAVE_GRACE_SECONDS = 60;

/** `PUT /api/attempts/:id/answers`: the latest answers, possibly from after a network loss. */
export const saveAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1),
        /** Checked against the shape of the question's kind by the server. */
        response: z.unknown(),
        /** When the learner gave it, by the server's clock as the page knows it. */
        savedAt: z.iso.datetime(),
        flagged: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(200),
});
export type SaveAnswersInput = z.input<typeof saveAnswersSchema>;

export const saveAnswersResultSchema = z.object({
  /** The server's time of the save: "Đã lưu lúc hh:mm". */
  savedAt: z.iso.datetime(),
  /** Answers stored; older than what the server has are skipped. */
  stored: z.number().int(),
});
export type SaveAnswersResult = z.infer<typeof saveAnswersResultSchema>;

/**
 * `POST /api/attempts/:id/submit`: by the learner, or by the page when time is up. The last
 * answers come along, in case the latest autosave has not gone yet.
 */
export const submitSchema = z.object({
  method: z.enum(['nguoi_hoc', 'het_gio']),
  answers: saveAnswersSchema.shape.answers.optional(),
});
export type SubmitInput = z.input<typeof submitSchema>;

export const submitResultSchema = z.object({
  status: z.enum(ATTEMPT_STATUSES),
  submittedAt: z.iso.datetime(),
});
export type SubmitResult = z.infer<typeof submitResultSchema>;
