import { z } from 'zod';
import { DEVICES } from './attempts';
import { SESSION_STATES } from './session-schedule';
import { CAMERA_MODES, VIOLATION_TYPES } from './sessions';

/** One learner of the class on G8 (US-34): their latest attempt of the session, if any. */
export const monitorLearnerSchema = z.object({
  learnerId: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  attemptId: z.string().nullable(),
  status: z.enum(['chua_vao', 'dang_lam', 'da_nop', 'bi_dung']),
  device: z.enum(DEVICES).nullable(),
  transfers: z
    .array(z.object({ from: z.enum(DEVICES), to: z.enum(DEVICES), at: z.string() }))
    .optional(),
  cameraOn: z.boolean(),
  answered: z.number().int(),
  /** `so_vi_pham`, 0..3. */
  violationCount: z.number().int(),
  /** No heartbeat for more than 30 seconds while working (US-31). */
  signalLost: z.boolean(),
  /** The last heartbeat, or the start before the first: how long the signal has been lost. */
  lastSeenAt: z.iso.datetime().nullable(),
  startedAt: z.iso.datetime().nullable(),
  submittedAt: z.iso.datetime().nullable(),
  deadlineAt: z.iso.datetime().nullable(),
});
export type MonitorLearner = z.infer<typeof monitorLearnerSchema>;

/** `monitor:event` (server → teacher): something to show at once on G8. */
export const MONITOR_EVENT_KINDS = [
  'violation',
  'started',
  'submitted',
  'stopped',
  'signal_lost',
  'updated',
] as const;
export const monitorEventSchema = z.object({
  sessionId: z.string(),
  kind: z.enum(MONITOR_EVENT_KINDS),
  attemptId: z.string(),
  learnerId: z.string(),
  at: z.iso.datetime(),
  type: z.enum(VIOLATION_TYPES).optional(),
  level: z.number().int().min(1).max(4).optional(),
  count: z.number().int().min(0).max(3).optional(),
  reason: z.string().optional(),
});
export type MonitorEvent = z.infer<typeof monitorEventSchema>;

/** `GET /api/sessions/:id/monitor`: the state of every learner of the class, now. */
export const monitorSnapshotSchema = z.object({
  session: z.object({
    id: z.string(),
    title: z.string(),
    classroomName: z.string(),
    openAt: z.iso.datetime(),
    closeAt: z.iso.datetime(),
    durationMinutes: z.number().int(),
    lateFullTime: z.boolean(),
    state: z.enum(SESSION_STATES),
    /** Whether the session uses the camera at all: "Camera tắt" only means something then. */
    camera: z.enum(CAMERA_MODES),
  }),
  serverTime: z.iso.datetime(),
  questionCount: z.number().int(),
  learners: z.array(monitorLearnerSchema),
  /** The latest events, newest first, for "Sự kiện mới". */
  events: z.array(monitorEventSchema),
});
export type MonitorSnapshot = z.infer<typeof monitorSnapshotSchema>;

/** `GET /api/monitor/attempts/:id/violations`: the full log of one attempt, newest first. */
export const monitorViolationSchema = z.object({
  id: z.string(),
  type: z.enum(VIOLATION_TYPES),
  reason: z.string(),
  counted: z.boolean(),
  level: z.number().int().nullable(),
  handling: z.enum(['chua', 'da_go']),
  dismissReason: z.string().nullable(),
  at: z.iso.datetime(),
  /** Raw browser events merged into it. */
  eventCount: z.number().int(),
  /** A photo was taken (US-39). */
  hasEvidence: z.boolean(),
});
export type MonitorViolation = z.infer<typeof monitorViolationSchema>;
export const monitorViolationsSchema = z.object({ violations: z.array(monitorViolationSchema) });

/** The card states of section 10.8, from the highest risk down. */
export const MONITOR_STATES = [
  'bi_dung',
  'bao_do',
  'canh_bao',
  'mat_ket_noi',
  'nhac_nho',
  'binh_thuong',
  'da_nop',
  'chua_vao',
] as const;
export type MonitorState = (typeof MONITOR_STATES)[number];

export function monitorStateOf(
  row: Pick<MonitorLearner, 'status' | 'violationCount' | 'signalLost'>,
): MonitorState {
  if (row.status === 'bi_dung') return 'bi_dung';
  if (row.status === 'da_nop') return 'da_nop';
  if (row.status === 'chua_vao') return 'chua_vao';
  if (row.violationCount >= 3) return 'bao_do';
  if (row.violationCount === 2) return 'canh_bao';
  if (row.signalLost) return 'mat_ket_noi';
  if (row.violationCount === 1) return 'nhac_nho';
  return 'binh_thuong';
}

/** Riskiest first; by name within a state. */
export function sortByRisk<T extends MonitorLearner>(rows: readonly T[]): T[] {
  const rank = (row: T) => MONITOR_STATES.indexOf(monitorStateOf(row));
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'vi'));
}

const NEEDS_ATTENTION: readonly MonitorState[] = ['bao_do', 'canh_bao', 'mat_ket_noi'];
export const needsAttention = (row: MonitorLearner) =>
  NEEDS_ATTENTION.includes(monitorStateOf(row));

/** The five tiles of G8 (four on a phone: no "Chưa vào"). */
export function monitorSummary(rows: readonly MonitorLearner[]) {
  return {
    working: rows.filter((row) => row.status === 'dang_lam').length,
    submitted: rows.filter((row) => row.status === 'da_nop').length,
    notStarted: rows.filter((row) => row.status === 'chua_vao').length,
    stopped: rows.filter((row) => row.status === 'bi_dung').length,
    attention: rows.filter(needsAttention).length,
  };
}

export const MONITOR_FILTERS = ['tat_ca', 'can_chu_y', 'bi_dung', 'da_nop'] as const;
export type MonitorFilter = (typeof MONITOR_FILTERS)[number];

/** Lowercase, without Vietnamese marks, for searching names typed without accents. */
const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();

export function filterMonitor<T extends MonitorLearner>(
  rows: readonly T[],
  filter: MonitorFilter,
  query: string,
): T[] {
  const needle = fold(query.trim());
  return rows.filter((row) => {
    if (filter === 'can_chu_y' && !needsAttention(row)) return false;
    if (filter === 'bi_dung' && row.status !== 'bi_dung') return false;
    if (filter === 'da_nop' && row.status !== 'da_nop') return false;
    if (!needle) return true;
    return fold(row.name).includes(needle) || fold(row.code ?? '').includes(needle);
  });
}
