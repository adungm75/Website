import { describe, expect, it } from 'vitest';
import { ageOn, dayIn, needsParentConsent, PARENT_CONSENT_AGE } from './age';

describe('ageOn: whole years on a day', () => {
  it('counts a birthday on the day itself', () => {
    expect(ageOn('2010-12-01', '2026-12-01')).toBe(16);
    expect(ageOn('2010-12-01', '2026-11-30')).toBe(15);
  });

  it('handles 29 February', () => {
    expect(ageOn('2012-02-29', '2028-02-28')).toBe(15);
    expect(ageOn('2012-02-29', '2028-02-29')).toBe(16);
    expect(ageOn('2012-02-29', '2027-03-01')).toBe(15);
  });
});

describe('dayIn: the calendar day in a time zone', () => {
  it('is already the next day in Vietnam at 17:00 UTC', () => {
    expect(dayIn('Asia/Ho_Chi_Minh', new Date('2026-11-30T17:00:00Z'))).toBe('2026-12-01');
    expect(dayIn('Asia/Ho_Chi_Minh', new Date('2026-11-30T16:59:59Z'))).toBe('2026-11-30');
  });
});

describe('needsParentConsent (US-41 criterion 1: under 16 when starting)', () => {
  const at = new Date('2026-12-01T01:00:00Z');
  it('is true under 16, false from the 16th birthday, and false without a birth date', () => {
    expect(PARENT_CONSENT_AGE).toBe(16);
    expect(needsParentConsent('2010-12-02', at, 'Asia/Ho_Chi_Minh')).toBe(true);
    expect(needsParentConsent('2010-12-01', at, 'Asia/Ho_Chi_Minh')).toBe(false);
    expect(needsParentConsent(null, at, 'Asia/Ho_Chi_Minh')).toBe(false);
  });
});
