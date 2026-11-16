import { Router } from 'express';
import type { SystemService } from './system.service';

export function createSystemRouter(service: SystemService): Router {
  const router = Router();

  // 503 lets Docker health checks and the reverse proxy notice a lost database.
  router.get('/health', async (_req, res) => {
    const health = await service.health();
    res.status(health.status === 'ok' ? 200 : 503).json(health);
  });

  // The exam page measures its offset against this clock, so the answer must never be cached.
  router.get('/time', (_req, res) => {
    res.set('Cache-Control', 'no-store').json(service.time());
  });

  return router;
}
