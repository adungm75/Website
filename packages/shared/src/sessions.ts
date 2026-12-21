import { z } from 'zod';
import { refineSchedule, scheduleFields, SESSION_STATES } from './session-schedule';

/**
 * Violation types of section 8.7. There is no 06: the loss of network is neither counted nor
 * recorded as a violation (US-28, decisions of 27/11 and 29/11/2026); the codes of the others
 * keep their numbers.
 */
export const VIOLATION_TYPES = [
  '01',
  '02',
  '03',
  '04',
  '05',
  '07',
  '08',
  '09',
  '10',
  '11',
] as const;
export const violationTypeSchema = z.enum(VIOLATION_TYPES);
export type ViolationType = z.infer<typeof violationTypeSchema>;

export const VIOLATION_LABELS: Record<ViolationType, string> = {
  '01': 'Không thấy mặt trước camera',
  '02': 'Có nhiều người trước camera',
  '03': 'Quay mặt đi chỗ khác',
  '04': 'Chuyển sang tab khác',
  '05': 'Rời trang thi hoặc ẩn trang',
  '07': 'Cửa sổ mất tiêu điểm',
  '08': 'Chuột rời vùng thi',
  '09': 'Bấm phím chụp màn hình',
  '11': 'Phát hiện điện thoại trong khung hình',
  '10': 'Thoát chế độ toàn màn hình',
};

/** `cau_hinh.xem_lai`: how much a learner sees of a submitted attempt (section 8.6). */
export const REVIEW_MODES = ['khong', 'chi_diem', 'bai_lam', 'bai_lam_va_dap_an'] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];

export const CAMERA_MODES = ['tat', 'tuy_chon', 'bat_buoc_may_tinh'] as const;
export const DEVICE_RULES = ['ca_hai', 'chi_may_tinh'] as const;

/** 01: no face for more than this many seconds (`thoi_gian_vang_mat_giay`, section 8.9). */
const noFaceSeconds = z
  .number({ error: 'Thời gian vắng mặt phải là một số.' })
  .int('Thời gian vắng mặt phải là số nguyên.')
  .min(1, 'Thời gian vắng mặt ít nhất 1 giây.')
  .max(60, 'Thời gian vắng mặt tối đa 60 giây.');
/** 03: head turned past this many degrees for more than 3 seconds (`goc_quay_dau_do`). */
const turnDegrees = z
  .number({ error: 'Góc quay đầu phải là một số.' })
  .int('Góc quay đầu phải là số nguyên.')
  .min(15, 'Góc quay đầu ít nhất 15°.')
  .max(80, 'Góc quay đầu tối đa 80°.');
const countedTypes = z
  .array(violationTypeSchema)
  .refine((types) => new Set(types).size === types.length, 'Loại vi phạm bị lặp.');

export const cameraThresholdsSchema = z.object({
  noFaceSeconds: noFaceSeconds.default(3),
  turnDegrees: turnDegrees.default(35),
});
export type CameraThresholds = z.infer<typeof cameraThresholdsSchema>;

/**
 * The proctoring of a session with every field required: what the administrator saves on Q3
 * (US-51), so that a change of one field never resets the others to section 8.4.
 */
export const proctoringSettingsSchema = z.object({
  enabled: z.boolean(),
  camera: z.enum(CAMERA_MODES),
  countedTypes,
  fullscreen: z.boolean(),
  thresholds: z.object({ noFaceSeconds, turnDegrees }),
});

/** What `POST /api/sessions` may say of proctoring; the rest comes from the school's defaults. */
export const proctoringOverrideSchema = z.object({
  enabled: z.boolean().optional(),
  camera: z.enum(CAMERA_MODES).optional(),
  countedTypes: countedTypes.optional(),
  phoneDetection: z.boolean().optional(),
  fullscreen: z.boolean().optional(),
  thresholds: z
    .object({ noFaceSeconds: noFaceSeconds.optional(), turnDegrees: turnDegrees.optional() })
    .optional(),
});
export type ProctoringOverride = z.infer<typeof proctoringOverrideSchema>;

/**
 * `CA_THI.cau_hinh`, every field with the default of section 8.4 and of the decisions of
 * 27/11/2026 (review shows the score; work and answers open K = 1 day after the session ends).
 */
export const sessionConfigSchema = z.object({
  shuffleQuestions: z.boolean().default(true),
  shuffleOptions: z.boolean().default(true),
  review: z.enum(REVIEW_MODES).default('chi_diem'),
  /** Work and right answers open this long after the session ends; null keeps `review`. */
  reviewAfter: z
    .object({
      amount: z
        .number({ error: 'K phải là một số.' })
        .int('K phải là số nguyên.')
        .min(1, 'K phải từ 1 trở lên.')
        .max(365, 'K tối đa 365.'),
      unit: z.enum(['gio', 'ngay']),
    })
    .nullable()
    .default({ amount: 1, unit: 'ngay' }),
  devices: z.enum(DEVICE_RULES).default('ca_hai'),
  proctoring: z
    .object({
      enabled: z.boolean().default(true),
      camera: z.enum(CAMERA_MODES).default('bat_buoc_may_tinh'),
      countedTypes: countedTypes.default(VIOLATION_TYPES.filter((t) => t !== '11')),
      phoneDetection: z.boolean().optional(),
      fullscreen: z.boolean().default(true),
      /** The camera's thresholds (section 8.9; Q3, US-51); 02 stays at one second. */
      thresholds: cameraThresholdsSchema.prefault({}),
    })
    .prefault({}),
});
export type SessionConfig = z.infer<typeof sessionConfigSchema>;
export type SessionConfigInput = z.input<typeof sessionConfigSchema>;

export const DEFAULT_SESSION_CONFIG: SessionConfig = sessionConfigSchema.parse({});

const title = z.string().trim().max(200, 'Tên ca thi dài tối đa 200 ký tự.');
const maxAttempts = z
  .number({ error: 'Số lần làm phải là một số.' })
  .int('Số lần làm phải là số nguyên.')
  .min(1, 'Số lần làm ít nhất là 1.')
  .max(10, 'Số lần làm tối đa là 10.');

/** `POST /api/sessions`: one session per chosen class (section 8.4). */
export const createSessionsSchema = z
  .object({
    examId: z.string().min(1, 'Vui lòng chọn đề thi.'),
    classroomIds: z
      .array(z.string().min(1))
      .min(1, 'Chọn ít nhất một lớp.')
      .max(50, 'Chọn tối đa 50 lớp một lần.')
      .refine((ids) => new Set(ids).size === ids.length, 'Một lớp được chọn hai lần.'),
    /** Empty: the exam's title. */
    title: title.optional(),
    ...scheduleFields,
    maxAttempts: maxAttempts.default(1),
    // Proctoring left out (or partly) is filled from the administrator's defaults (US-51).
    config: sessionConfigSchema
      .omit({ proctoring: true })
      .extend({ proctoring: proctoringOverrideSchema.optional() })
      .prefault({}),
  })
  .superRefine(refineSchedule);
export type CreateSessionsInput = z.input<typeof createSessionsSchema>;
export type CreateSessionsData = z.output<typeof createSessionsSchema>;

/** `PATCH /api/sessions/:id`: the whole schedule and configuration are sent again. */
export const updateSessionSchema = z
  .object({
    title: title.min(1, 'Vui lòng nhập tên ca thi.'),
    ...scheduleFields,
    maxAttempts,
    config: sessionConfigSchema,
  })
  .superRefine(refineSchedule);
export type UpdateSessionInput = z.input<typeof updateSessionSchema>;

export const sessionStateSchema = z.enum(SESSION_STATES);

/** One session as its teacher sees it. */
export const sessionSchema = z.object({
  id: z.string(),
  title: z.string(),
  exam: z.object({ id: z.string(), title: z.string() }),
  classroom: z.object({ id: z.string(), name: z.string(), termId: z.string() }),
  assignAt: z.iso.datetime().nullable(),
  openAt: z.iso.datetime(),
  closeAt: z.iso.datetime(),
  durationMinutes: z.number().int(),
  lateFullTime: z.boolean(),
  maxAttempts: z.number().int(),
  config: sessionConfigSchema,
  cancelledAt: z.iso.datetime().nullable(),
  /** Derived from the server clock, never stored (US-21). */
  state: sessionStateSchema,
  /** When the last attempt must be in, as things stand. */
  endsAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});
export type SessionView = z.infer<typeof sessionSchema>;

/** `GET /api/sessions?termId=` */
export const sessionQuerySchema = z.object({
  termId: z.string().min(1, 'Vui lòng chọn kì học.'),
});
