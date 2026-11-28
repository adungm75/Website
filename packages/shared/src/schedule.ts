import { z } from 'zod';
import { SESSION_STATES } from './session-schedule';

/** One session in a learner's schedule (H1): what they need to plan, nothing about answers. */
export const learnerSessionSchema = z.object({
  id: z.string(),
  title: z.string(),
  classroom: z.object({ id: z.string(), name: z.string() }),
  subjectName: z.string(),
  termId: z.string(),
  openAt: z.iso.datetime(),
  closeAt: z.iso.datetime(),
  durationMinutes: z.number().int(),
  state: z.enum(SESSION_STATES),
  attemptsUsed: z.number().int(),
  maxAttempts: z.number().int(),
  /** The learner has an attempt in progress here, to go back to (also after the close time). */
  hasActiveAttempt: z.boolean(),
});
export type LearnerSession = z.infer<typeof learnerSessionSchema>;

/** `GET /api/me/schedule?termId=` */
export const scheduleQuerySchema = z.object({ termId: z.string().min(1).optional() });

/** The groups of H1 (US-25 criterion 1). */
export type ScheduleGroup = 'dang_mo' | 'sap_toi' | 'da_qua';

export function scheduleGroupOf(
  session: Pick<LearnerSession, 'state' | 'hasActiveAttempt'>,
): ScheduleGroup {
  if (session.state === 'dang_mo' || session.hasActiveAttempt) return 'dang_mo';
  if (session.state === 'da_giao' || session.state === 'chua_giao') return 'sap_toi';
  return 'da_qua';
}
