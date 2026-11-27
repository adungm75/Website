import { createQuestionSchema, questionQuerySchema, updateQuestionSchema } from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { QuestionsService } from './questions.service';

/** The question bank is for teachers and administrators only: learners never see answers. */
export function createQuestionsRouter(deps: { service: QuestionsService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');

  router.get('/questions', ...staff, async (req, res) => {
    res.json(await service.list(currentUser(res), questionQuerySchema.parse(req.query)));
  });
  router.post('/questions', ...staff, async (req, res) => {
    const input = createQuestionSchema.parse(req.body);
    res.status(201).json(await service.create(currentUser(res), input));
  });
  router.get('/questions/:id', ...staff, async (req, res) => {
    res.json(await service.get(currentUser(res), String(req.params.id)));
  });
  router.patch('/questions/:id', ...staff, async (req, res) => {
    const input = updateQuestionSchema.parse(req.body);
    res.json(await service.update(currentUser(res), String(req.params.id), input));
  });
  router.delete('/questions/:id', ...staff, async (req, res) => {
    await service.delete(currentUser(res), String(req.params.id));
    res.status(204).end();
  });

  return router;
}
