import { createExamSchema, examQuerySchema, randomPickSchema, updateExamSchema } from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { ExamsService } from './exams.service';

/** Exams hold answers: teachers and administrators only. */
export function createExamsRouter(deps: { service: ExamsService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');

  router.get('/exams', ...staff, async (req, res) => {
    res.json(await service.list(currentUser(res), examQuerySchema.parse(req.query)));
  });
  router.post('/exams', ...staff, async (req, res) => {
    const input = createExamSchema.parse(req.body);
    res.status(201).json(await service.create(currentUser(res), input));
  });
  router.get('/exams/:id', ...staff, async (req, res) => {
    res.json(await service.get(currentUser(res), String(req.params.id)));
  });
  router.patch('/exams/:id', ...staff, async (req, res) => {
    const input = updateExamSchema.parse(req.body);
    res.json(await service.update(currentUser(res), String(req.params.id), input));
  });
  router.post('/exams/:id/duplicate', ...staff, async (req, res) => {
    res.status(201).json(await service.duplicate(currentUser(res), String(req.params.id)));
  });
  router.post('/exams/:id/random-pick', ...staff, async (req, res) => {
    const input = randomPickSchema.parse(req.body);
    res.json(await service.randomPick(currentUser(res), String(req.params.id), input));
  });

  return router;
}
