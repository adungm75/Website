import { describe, expect, it } from 'vitest';
import { normalizePhoneNumber } from './phone';

describe('normalizePhoneNumber', () => {
  it('turns a Vietnamese number typed with a leading 0 into E.164', () => {
    expect(normalizePhoneNumber('0901234567')).toBe('+84901234567');
  });

  it('accepts the country code with or without the plus sign', () => {
    expect(normalizePhoneNumber('84901234567')).toBe('+84901234567');
    expect(normalizePhoneNumber('+84901234567')).toBe('+84901234567');
  });

  it('ignores spaces, dots, dashes and brackets people type for readability', () => {
    expect(normalizePhoneNumber(' 090 123 45 67 ')).toBe('+84901234567');
    expect(normalizePhoneNumber('090.123.4567')).toBe('+84901234567');
    expect(normalizePhoneNumber('(+84) 90-123-4567')).toBe('+84901234567');
  });

  it('keeps a foreign number that is already in E.164', () => {
    expect(normalizePhoneNumber('+14155552671')).toBe('+14155552671');
  });

  it.each([
    ['', 'empty'],
    ['abc', 'letters'],
    ['090123456', 'too short'],
    ['09012345678', 'too long for a local number'],
    ['1901234567', 'local number without the leading 0'],
    ['+0901234567', 'country code starting with 0'],
    ['+8490123456789012', 'longer than E.164 allows'],
    ['a@example.com', 'an email address'],
  ])('rejects %j (%s)', (input) => {
    expect(normalizePhoneNumber(input)).toBeNull();
  });
});
