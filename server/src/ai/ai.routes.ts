import { generateQuestionsSchema } from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { AiService } from './ai.service';

/** The AI assistant is for teachers and administrators only; learners get 403 (US-46). */
export function createAiRouter(deps: { service: AiService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');

  router.get('/ai/usage', ...staff, async (_req, res) => {
    res.json(await service.usage(currentUser(res)));
  });
  router.post('/ai/generate', ...staff, async (req, res) => {
    const input = generateQuestionsSchema.parse(req.body);
    res.status(201).json(await service.generate(currentUser(res), input));
  });

  return router;
}
