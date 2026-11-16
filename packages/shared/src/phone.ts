/**
 * Phone numbers are stored and compared in E.164 form (`+84901234567`). People type them the
 * local way (`0901234567`, with spaces or dots), so every entry point normalises first.
 * A number without a country code is read as Vietnamese.
 *
 * @returns the E.164 number, or `null` when the input is not a phone number.
 */
export function normalizePhoneNumber(input: string): string | null {
  const compact = input.replace(/[\s.\-()]/g, '');

  let candidate = compact;
  if (/^0\d{9}$/.test(compact)) {
    candidate = `+84${compact.slice(1)}`;
  } else if (/^84\d{9}$/.test(compact)) {
    candidate = `+${compact}`;
  }

  return /^\+[1-9]\d{7,14}$/.test(candidate) ? candidate : null;
}
