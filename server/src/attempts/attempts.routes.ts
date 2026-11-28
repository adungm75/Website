import { saveAnswersSchema, submitSchema } from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { AttemptsService } from './attempts.service';
import type { ResultsService } from './results.service';

/** Learners take their own attempts (section 9.1 "Làm bài"). */
export function createAttemptsRouter(deps: {
  service: AttemptsService;
  results: ResultsService;
  authz: Authz;
}): Router {
  const { service, results, authz } = deps;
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
  router.get('/attempts/:id/result', ...learner, async (req, res) => {
    res.json(await results.result(currentUser(res), String(req.params.id)));
  });
  router.get('/me/results', ...learner, async (_req, res) => {
    res.json(await results.mine(currentUser(res)));
  });
  router.get('/attempts/:id', ...learner, async (req, res) => {
    res.json(await service.get(currentUser(res), String(req.params.id)));
  });

  return router;
}
