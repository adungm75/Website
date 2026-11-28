import { saveAnswersSchema, submitSchema } from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { AttemptsService } from './attempts.service';

/** Learners take their own attempts (section 9.1 "Làm bài"). */
export function createAttemptsRouter(deps: { service: AttemptsService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const learner = authz.requireRole('nguoi_hoc');

  router.get('/sessions/:id/prepare', ...learner, async (req, res) => {
    res.json(await service.prepare(currentUser(res), String(req.params.id), req.get('user-agent')));
  });
  router.post('/sessions/:id/start', ...learner, async (req, res) => {
    const result = await service.start(
      currentUser(res),
      String(req.params.id),
      req.get('user-agent'),
    );
    res.status(result.resumed ? 200 : 201).json(result);
  });
  router.put('/attempts/:id/answers', ...learner, async (req, res) => {
    const input = saveAnswersSchema.parse(req.body);
    res.json(await service.saveAnswers(currentUser(res), String(req.params.id), input));
  });
  router.post('/attempts/:id/submit', ...learner, async (req, res) => {
    const input = submitSchema.parse(req.body);
    res.json(await service.submit(currentUser(res), String(req.params.id), input));
  });
  router.get('/attempts/:id', ...learner, async (req, res) => {
    res.json(await service.get(currentUser(res), String(req.params.id)));
  });

  return router;
}
