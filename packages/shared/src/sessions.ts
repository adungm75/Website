import { z } from 'zod';
import { refineSchedule, scheduleFields, SESSION_STATES } from './session-schedule';

/** Violation types of section 8.7. */
export const VIOLATION_TYPES = [
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '10',
] as const;
export const violationTypeSchema = z.enum(VIOLATION_TYPES);
export type ViolationType = z.infer<typeof violationTypeSchema>;

/** Loss of network (06) is only recorded, never counted (US-28, decision of 27/11/2026). */
export const RECORDED_ONLY: readonly ViolationType[] = ['06'];
export const COUNTABLE_TYPES = VIOLATION_TYPES.filter((type) => !RECORDED_ONLY.includes(type));

export const VIOLATION_LABELS: Record<ViolationType, string> = {
  '01': 'Không thấy mặt trước camera',
  '02': 'Có nhiều người trước camera',
  '03': 'Quay mặt đi chỗ khác',
  '04': 'Chuyển sang tab khác',
  '05': 'Rời trang thi hoặc ẩn trang',
  '06': 'Mất kết nối mạng',
  '07': 'Cửa sổ mất tiêu điểm',
  '08': 'Chuột rời vùng thi',
  '09': 'Bấm phím chụp màn hình',
  '10': 'Thoát chế độ toàn màn hình',
};

/** `cau_hinh.xem_lai`: how much a learner sees of a submitted attempt (section 8.6). */
export const REVIEW_MODES = ['khong', 'chi_diem', 'bai_lam', 'bai_lam_va_dap_an'] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];

export const CAMERA_MODES = ['tat', 'tuy_chon', 'bat_buoc_may_tinh'] as const;
export const DEVICE_RULES = ['ca_hai', 'chi_may_tinh'] as const;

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
      countedTypes: z
        .array(violationTypeSchema)
        .refine((types) => !types.some((type) => RECORDED_ONLY.includes(type)), {
          message: 'Mất kết nối mạng chỉ được ghi nhận, không tính là vi phạm.',
        })
        .refine((types) => new Set(types).size === types.length, 'Loại vi phạm bị lặp.')
        .default([...COUNTABLE_TYPES]),
      fullscreen: z.boolean().default(true),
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
    config: sessionConfigSchema.prefault({}),
  })
  .superRefine(refineSchedule);
export type CreateSessionsInput = z.input<typeof createSessionsSchema>;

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
