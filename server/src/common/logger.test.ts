import { describe, expect, it } from 'vitest';
import { loggedUrl } from './logger';

describe('loggedUrl', () => {
  it('keeps the signature of a photo link out of the log (US-39)', () => {
    expect(loggedUrl('/api/evidence/vp1/image?exp=1764000000000&sig=SECRET')).toBe(
      '/api/evidence/vp1/image',
    );
    expect(loggedUrl('/api/evidence/vp1/image?exp=1&sig=SECRET')).not.toContain('SECRET');
  });

  it('keeps other URLs as they are', () => {
    expect(loggedUrl('/api/me/schedule?termId=t1')).toBe('/api/me/schedule?termId=t1');
  });
});
