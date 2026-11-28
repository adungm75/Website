import { describe, expect, it } from 'vitest';
import { formatSchoolTime, fromWallTime, toWallTime } from './school-time';

describe('school time', () => {
  it('reads a field as Vietnam time, whatever the browser’s timezone', () => {
    expect(fromWallTime('2026-12-01T15:00')).toBe('2026-12-01T08:00:00.000Z');
    expect(fromWallTime('2026-12-01T00:30')).toBe('2026-11-30T17:30:00.000Z');
  });

  it('turns an instant back into the field’s value', () => {
    expect(toWallTime('2026-12-01T08:00:00.000Z')).toBe('2026-12-01T15:00');
    expect(toWallTime('2026-11-30T17:30:00.000Z')).toBe('2026-12-01T00:30');
  });

  it('works in a timezone with summer time too', () => {
    expect(fromWallTime('2026-07-01T12:00', 'Europe/Paris')).toBe('2026-07-01T10:00:00.000Z');
    expect(fromWallTime('2026-12-01T12:00', 'Europe/Paris')).toBe('2026-12-01T11:00:00.000Z');
  });

  it('gives nothing for an incomplete field', () => {
    expect(fromWallTime('')).toBeUndefined();
    expect(fromWallTime('2026-12-01')).toBeUndefined();
  });

  it('formats an instant the Vietnamese way', () => {
    expect(formatSchoolTime('2026-12-01T08:05:00.000Z')).toBe('15:05 · 01/12/2026');
  });
});
