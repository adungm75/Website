import { describe, expect, it } from 'vitest';
import { translateAuthError } from './auth-errors';

describe('translateAuthError', () => {
  it('keeps the status and code of a known failure and words it in Vietnamese', () => {
    const error = translateAuthError(401, {
      code: 'INVALID_EMAIL_OR_PASSWORD',
      message: 'Invalid email or password',
    });
    expect(error).toMatchObject({
      status: 401,
      code: 'INVALID_EMAIL_OR_PASSWORD',
      message: 'Email hoặc mật khẩu không đúng.',
    });
  });

  it('never passes an English library message through', () => {
    const error = translateAuthError(403, { code: 'INVALID_ORIGIN', message: 'Invalid origin' });
    expect(error).toMatchObject({ status: 403, code: 'FORBIDDEN', message: 'Yêu cầu bị từ chối.' });
  });

  it('falls back on the status when the body is not JSON', () => {
    expect(translateAuthError(404, null)).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(translateAuthError(429, 'Too many requests')).toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
    });
  });

  it('hides the details of an unexpected library failure', () => {
    const error = translateAuthError(502, { message: 'connect ECONNREFUSED 10.0.0.5:3306' });
    expect(error).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
    expect(error.message).not.toMatch(/ECONNREFUSED/);
  });
});
