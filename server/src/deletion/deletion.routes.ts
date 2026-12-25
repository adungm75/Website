import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { DeletionService } from './deletion.service';

export function createDeletionRouter(deps: { service: DeletionService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');
  const admin = authz.requireRole('quan_tri');

  router.delete('/classes/:id', ...staff, async (req, res) => {
    await service.deleteClass(currentUser(res), String(req.params.id));
    res.sendStatus(204);
  });
  router.delete('/exams/:id', ...staff, async (req, res) => {
    await service.deleteExam(currentUser(res), String(req.params.id));
    res.sendStatus(204);
  });
  router.delete('/sessions/:id', ...admin, async (req, res) => {
    await service.deleteSession(currentUser(res), String(req.params.id));
    res.sendStatus(204);
  });
  router.delete('/admin/users/:id', ...admin, async (req, res) => {
    await service.deleteUser(currentUser(res), String(req.params.id));
    res.sendStatus(204);
  });

  return router;
}
