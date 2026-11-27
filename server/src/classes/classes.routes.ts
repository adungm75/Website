import {
  classQuerySchema,
  createClassSchema,
  joinClassSchema,
  updateClassSchema,
} from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { ClassesService } from './classes.service';

export function createClassesRouter(deps: { service: ClassesService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');
  const learner = authz.requireRole('nguoi_hoc');

  router.post('/classes/join', ...learner, async (req, res) => {
    const { code } = joinClassSchema.parse(req.body);
    res.json(await service.join(currentUser(res), code));
  });
  router.get('/me/classes', ...learner, async (_req, res) => {
    res.json(await service.listMyClasses(currentUser(res)));
  });

  router.get('/classes', ...staff, async (req, res) => {
    const { termId } = classQuerySchema.parse(req.query);
    res.json(await service.listClasses(currentUser(res), termId));
  });
  // Classes belong to the people who teach them (section 8.2): administrators manage, not own.
  router.post('/classes', ...authz.requireRole('nguoi_day'), async (req, res) => {
    res
      .status(201)
      .json(await service.createClass(currentUser(res), createClassSchema.parse(req.body)));
  });
  router.get('/classes/:id', ...staff, async (req, res) => {
    res.json(await service.getClass(currentUser(res), String(req.params.id)));
  });
  router.patch('/classes/:id', ...staff, async (req, res) => {
    const changes = updateClassSchema.parse(req.body);
    res.json(await service.updateClass(currentUser(res), String(req.params.id), changes));
  });
  router.delete('/classes/:id', ...staff, async (req, res) => {
    await service.deleteClass(currentUser(res), String(req.params.id));
    res.status(204).end();
  });
  router.delete('/classes/:id/members/:userId', ...staff, async (req, res) => {
    await service.removeMember(currentUser(res), String(req.params.id), String(req.params.userId));
    res.status(204).end();
  });

  return router;
}
