import { healthResponseSchema, serverTimeResponseSchema } from '@app/shared';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestContext, TEST_NOW } from '../../test/context';
import { createApp } from '../app';

const ctx = createTestContext();
const app = createApp(ctx.container);

afterAll(() => ctx.close());

describe('GET /api/health', () => {
  it('answers 200 with database ok when MySQL is reachable', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(healthResponseSchema.parse(res.body)).toEqual({ status: 'ok', database: 'ok' });
  });
});

describe('GET /api/time', () => {
  it('returns the server clock and forbids caching', async () => {
    const res = await request(app).get('/api/time');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(serverTimeResponseSchema.parse(res.body)).toEqual({
      now: TEST_NOW,
      epochMs: new Date(TEST_NOW).getTime(),
    });
  });

  it('follows the clock when time passes', async () => {
    ctx.clock.advance(90_000);
    const res = await request(app).get('/api/time');
    expect(res.body.now).toBe('2026-11-16T03:01:30.000Z');
  });
});

describe('API basics', () => {
  it('answers unknown API paths with the unified 404 body', async () => {
    const res = await request(app).get('/api/khong-co');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('does not advertise the framework', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
