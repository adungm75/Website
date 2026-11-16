import { apiErrorSchema } from '@app/shared';
import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createErrorHandler, notFoundHandler } from './error-middleware';
import { AppError } from './errors';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.get('/app-error', () => {
    throw new AppError(409, 'CONFLICT', 'Mã tham gia đã tồn tại.', { field: 'joinCode' });
  });
  app.post('/validate', (req, res) => {
    const body = z
      .object({ title: z.string().min(1), points: z.number().positive() })
      .parse(req.body);
    res.json(body);
  });
  app.get('/async-crash', async () => {
    await Promise.resolve();
    throw new Error('secret database password is hunter2');
  });
  app.use(notFoundHandler);
  app.use(createErrorHandler(pino({ level: 'silent' })));
  return app;
}

describe('error middleware', () => {
  it('turns an AppError into the unified error body with its status', async () => {
    const res = await request(buildApp()).get('/app-error');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: {
        code: 'CONFLICT',
        message: 'Mã tham gia đã tồn tại.',
        details: { field: 'joinCode' },
      },
    });
  });

  it('answers 400 VALIDATION_ERROR with one entry per invalid field for Zod errors', async () => {
    const res = await request(buildApp()).post('/validate').send({ title: '', points: -1 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toBe('Dữ liệu gửi lên không hợp lệ.');
    const details = res.body.error.details as { path: string; message: string }[];
    expect(details.map((d) => d.path).sort()).toEqual(['points', 'title']);
    expect(details.every((d) => d.message.length > 0)).toBe(true);
  });

  it('answers 400 for a malformed JSON body', async () => {
    const res = await request(buildApp())
      .post('/validate')
      .set('Content-Type', 'application/json')
      .send('{"title": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('hides the cause of unexpected errors, including rejected async handlers', async () => {
    const res = await request(buildApp()).get('/async-crash');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Đã có lỗi xảy ra ở máy chủ. Vui lòng thử lại.' },
    });
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
  });

  it('answers 404 NOT_FOUND in the same shape for unknown paths', async () => {
    const res = await request(buildApp()).get('/khong-co');
    expect(res.status).toBe(404);
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
