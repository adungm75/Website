import {
  createSessionsSchema,
  scheduleQuerySchema,
  sessionQuerySchema,
  updateSessionSchema,
} from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { SessionsService } from './sessions.service';

/** Scheduling sessions is for teachers and administrators; learners get their own routes. */
export function createSessionsRouter(deps: { service: SessionsService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');
  const learner = authz.requireRole('nguoi_hoc');

  router.get('/me/schedule', ...learner, async (req, res) => {
    const { termId } = scheduleQuerySchema.parse(req.query);
    res.json(await service.schedule(currentUser(res), termId));
  });

  router.get('/sessions', ...staff, async (req, res) => {
    const { termId } = sessionQuerySchema.parse(req.query);
    res.json(await service.list(currentUser(res), termId));
  });
  router.post('/sessions', ...staff, async (req, res) => {
    const input = createSessionsSchema.parse(req.body);
    res.status(201).json(await service.create(currentUser(res), input));
  });
  router.get('/sessions/:id', ...staff, async (req, res) => {
    res.json(await service.get(currentUser(res), String(req.params.id)));
  });
  router.patch('/sessions/:id', ...staff, async (req, res) => {
    const input = updateSessionSchema.parse(req.body);
    res.json(await service.update(currentUser(res), String(req.params.id), input));
  });
  router.post('/sessions/:id/cancel', ...staff, async (req, res) => {
    res.json(await service.cancel(currentUser(res), String(req.params.id)));
  });

  return router;
}
