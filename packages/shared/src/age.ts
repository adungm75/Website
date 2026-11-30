/** Under this age a parent must agree before the camera runs (section 8.10, US-41). */
export const PARENT_CONSENT_AGE = 16;

/** The calendar day (`YYYY-MM-DD`) of an instant in a time zone. */
export function dayIn(timeZone: string, at: Date): string {
  // `en-CA` writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/** Whole years from `birthDay` to `day` (both `YYYY-MM-DD`); born on 29/2, one is older on 1/3. */
export function ageOn(birthDay: string, day: string): number {
  const [by, bm, bd] = birthDay.split('-').map(Number) as [number, number, number];
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const hadBirthday = m > bm || (m === bm && d >= bd);
  return y - by - (hadBirthday ? 0 : 1);
}

/**
 * Whether a learner needs a parent's consent at `at`: under 16 on that day at the school.
 * Without a birth date the learner is taken as an adult (a university does not ask for it; a
 * high school asks before any exam).
 */
export function needsParentConsent(birthDay: string | null, at: Date, timeZone: string): boolean {
  return birthDay !== null && ageOn(birthDay, dayIn(timeZone, at)) < PARENT_CONSENT_AGE;
}
