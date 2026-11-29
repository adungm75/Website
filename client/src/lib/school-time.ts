import { DEFAULT_TIMEZONE } from '@app/shared';

/**
 * Times are stored in UTC and shown in the school's timezone (section 6), whatever the clock of
 * the browser says. These helpers turn a `datetime-local` field (`YYYY-MM-DDTHH:mm`, read as
 * the school's wall time) into an instant and back.
 */
export const SCHOOL_TIMEZONE = DEFAULT_TIMEZONE;

const WALL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** The wall-clock parts of `instant` in `timeZone`. */
function wallParts(instant: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

/** How far `timeZone` is ahead of UTC at `instant`, in milliseconds. */
function offsetAt(instant: Date, timeZone: string): number {
  const wall = wallParts(instant, timeZone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  return asUtc - Math.floor(instant.getTime() / 60_000) * 60_000;
}

/** `2026-12-01T15:00` at the school → ISO in UTC; undefined when the field is not complete. */
export function fromWallTime(value: string, timeZone = SCHOOL_TIMEZONE): string | undefined {
  const match = WALL.exec(value);
  if (!match) return undefined;
  const [, y, mo, d, h, mi] = match.map(Number) as number[];
  const guess = Date.UTC(y!, mo! - 1, d!, h!, mi!);
  // The offset at the guessed instant is right except within an hour of a change of offset.
  const instant = new Date(guess - offsetAt(new Date(guess), timeZone));
  return Number.isNaN(instant.getTime()) ? undefined : instant.toISOString();
}

const pad = (n: number) => String(n).padStart(2, '0');

/** An ISO instant → the school's wall time for a `datetime-local` field. */
export function toWallTime(iso: string, timeZone = SCHOOL_TIMEZONE): string {
  const wall = wallParts(new Date(iso), timeZone);
  return `${wall.year}-${pad(wall.month)}-${pad(wall.day)}T${pad(wall.hour)}:${pad(wall.minute)}`;
}

/** `15:00 · 01/12/2026`, at the school. */
export function formatSchoolTime(iso: string | Date, timeZone = SCHOOL_TIMEZONE): string {
  const wall = wallParts(new Date(iso), timeZone);
  return `${pad(wall.hour)}:${pad(wall.minute)} · ${pad(wall.day)}/${pad(wall.month)}/${wall.year}`;
}

/** `hh:mm` in the school's timezone. */
export function formatSchoolClock(iso: string, timeZone = SCHOOL_TIMEZONE): string {
  const { hour, minute } = wallParts(new Date(iso), timeZone);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
