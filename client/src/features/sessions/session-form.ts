import {
  createSessionsSchema,
  updateSessionSchema,
  DEFAULT_SESSION_CONFIG,
  SessionSchedule,
  type CreateSessionsInput,
  type SessionConfig,
  type SessionState,
  type SessionView,
  type UpdateSessionInput,
} from '@app/shared';
import { fromWallTime, toWallTime } from '@/lib/school-time';

export const STATE_LABELS: Record<SessionState, string> = {
  chua_giao: 'Chưa giao',
  da_giao: 'Đã giao',
  dang_mo: 'Đang mở',
  dong_vao_thi: 'Hết giờ vào thi',
  da_ket_thuc: 'Đã kết thúc',
  da_huy: 'Đã hủy',
};

/** The G7 form as typed: times are the school's wall time, numbers are text. */
export interface SessionFormValues {
  examId: string;
  classroomIds: string[];
  title: string;
  /** Empty: assigned at once. */
  assignAt: string;
  openAt: string;
  closeAt: string;
  durationMinutes: string;
  lateFullTime: boolean;
  maxAttempts: string;
  config: SessionConfig;
  /**
   * The stored instants of a session being changed: a time left as it was is sent back exactly
   * (with its seconds), so the server does not take it for a change.
   */
  stored?: { assignAt: string | null; openAt: string; closeAt: string };
}

/** A new session, from the school's defaults (US-51) or those of section 8.4. */
export function emptyForm(
  examId = '',
  config: SessionConfig = DEFAULT_SESSION_CONFIG,
): SessionFormValues {
  return {
    examId,
    classroomIds: [],
    title: '',
    assignAt: '',
    openAt: '',
    closeAt: '',
    durationMinutes: '45',
    lateFullTime: true,
    maxAttempts: '1',
    config: structuredClone(config),
  };
}

export function fromSession(session: SessionView): SessionFormValues {
  return {
    examId: session.exam.id,
    classroomIds: [session.classroom.id],
    title: session.title,
    assignAt: session.assignAt ? toWallTime(session.assignAt) : '',
    openAt: toWallTime(session.openAt),
    closeAt: toWallTime(session.closeAt),
    durationMinutes: String(session.durationMinutes),
    lateFullTime: session.lateFullTime,
    maxAttempts: String(session.maxAttempts),
    config: structuredClone(session.config),
    stored: { assignAt: session.assignAt, openAt: session.openAt, closeAt: session.closeAt },
  };
}

const number = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));
/** An incomplete time goes as an empty string, which the schema names as not valid. */
const instant = (wall: string, stored?: string | null) =>
  stored && toWallTime(stored) === wall ? stored : (fromWallTime(wall) ?? '');

export function toCreateInput(values: SessionFormValues): CreateSessionsInput {
  return {
    examId: values.examId,
    classroomIds: values.classroomIds,
    ...(values.title.trim() && { title: values.title.trim() }),
    assignAt: values.assignAt ? instant(values.assignAt, values.stored?.assignAt) : null,
    openAt: instant(values.openAt, values.stored?.openAt),
    closeAt: instant(values.closeAt, values.stored?.closeAt),
    durationMinutes: number(values.durationMinutes),
    lateFullTime: values.lateFullTime,
    maxAttempts: number(values.maxAttempts),
    config: values.config,
  };
}

export function toUpdateInput(values: SessionFormValues): UpdateSessionInput {
  const input = toCreateInput(values);
  return {
    title: values.title.trim(),
    assignAt: input.assignAt,
    openAt: input.openAt,
    closeAt: input.closeAt,
    durationMinutes: input.durationMinutes,
    lateFullTime: input.lateFullTime,
    maxAttempts: number(values.maxAttempts),
    config: values.config,
  };
}

/** First message per field, checked by the same schema as the server, as the teacher types. */
export function formErrors(
  values: SessionFormValues,
  mode: 'create' | 'update' = 'create',
): Partial<Record<string, string>> {
  const result =
    mode === 'create'
      ? createSessionsSchema.safeParse(toCreateInput(values))
      : updateSessionSchema.safeParse(toUpdateInput(values));
  const errors: Partial<Record<string, string>> = {};
  if (result.success) return errors;
  for (const issue of result.error.issues) {
    errors[issue.path.join('.')] ??= issue.message;
  }
  return errors;
}

export interface TimelinePoint {
  label: string;
  /** ISO; null for "as soon as it is saved". */
  at: string | null;
}

/** The preview under the form: assign, open, close and when the last attempt must be in. */
export function timeline(values: SessionFormValues): TimelinePoint[] | undefined {
  const input = toCreateInput(values);
  const parsed = createSessionsSchema.safeParse({
    ...input,
    // The classes and exam do not change the times.
    examId: 'x',
    classroomIds: ['x'],
  });
  if (!parsed.success) return undefined;
  const schedule = new SessionSchedule({ ...parsed.data, cancelledAt: null });
  return [
    { label: 'Giao', at: parsed.data.assignAt?.toISOString() ?? null },
    { label: 'Mở', at: parsed.data.openAt.toISOString() },
    { label: 'Đóng vào thi', at: parsed.data.closeAt.toISOString() },
    { label: 'Bài cuối phải nộp', at: schedule.end(0).toISOString() },
  ];
}
