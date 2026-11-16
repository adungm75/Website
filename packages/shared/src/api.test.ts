import { describe, expect, it } from 'vitest';
import { apiErrorSchema, serverTimeResponseSchema } from './api';

describe('apiErrorSchema', () => {
  it('accepts the unified error body with and without details', () => {
    const body = { error: { code: 'NOT_FOUND', message: 'Không tìm thấy dữ liệu.' } };
    expect(apiErrorSchema.parse(body)).toEqual(body);
    expect(
      apiErrorSchema.safeParse({ error: { ...body.error, details: [{ path: 'email' }] } }).success,
    ).toBe(true);
  });

  it('rejects bodies that are not wrapped in `error` or miss the message', () => {
    expect(apiErrorSchema.safeParse({ code: 'NOT_FOUND', message: 'x' }).success).toBe(false);
    expect(apiErrorSchema.safeParse({ error: { code: 'NOT_FOUND' } }).success).toBe(false);
  });
});

describe('serverTimeResponseSchema', () => {
  it('requires an ISO-8601 UTC timestamp and integer milliseconds', () => {
    const now = new Date('2026-11-16T03:00:00.000Z');
    expect(
      serverTimeResponseSchema.safeParse({ now: now.toISOString(), epochMs: now.getTime() })
        .success,
    ).toBe(true);
    expect(
      serverTimeResponseSchema.safeParse({ now: '16/11/2026 10:00', epochMs: now.getTime() })
        .success,
    ).toBe(false);
  });
});
