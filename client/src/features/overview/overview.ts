import { dayIn, type SessionView } from '@app/shared';
import { SCHOOL_TIMEZONE } from '@/lib/school-time';

export interface Overview {
  /** Open, or closed to new entries with attempts still running: G8 is useful. */
  ongoing: SessionView[];
  /**
   * The other sessions that open or end on the school's day, cancelled ones left out, in order
   * of opening. One running past midnight is still "today" on the day it ends.
   */
  today: SessionView[];
}

const dayOf = (at: string | number) => dayIn(SCHOOL_TIMEZONE, new Date(at));

/** What G1 shows of the term's sessions at `now` (the server's time). */
export function overviewOf(sessions: readonly SessionView[], now: number): Overview {
  const today = dayOf(now);
  const byOpening = [...sessions].sort((a, b) => a.openAt.localeCompare(b.openAt));
  const isOngoing = (s: SessionView) => s.state === 'dang_mo' || s.state === 'dong_vao_thi';
  return {
    ongoing: byOpening.filter(isOngoing),
    today: byOpening.filter(
      (s) =>
        !isOngoing(s) &&
        s.state !== 'da_huy' &&
        (dayOf(s.openAt) === today || dayOf(s.endsAt) === today),
    ),
  };
}
