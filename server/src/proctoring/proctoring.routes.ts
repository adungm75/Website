import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { ProctoringService } from './proctoring.service';

/** Proctoring over HTTP (section 9.1 "Giám sát"); browser events come over the socket. */
export function createProctoringRouter(deps: {
  service: ProctoringService;
  authz: Authz;
}): Router {
  const { service, authz } = deps;
  const router = Router();
  const learner = authz.requireRole('nguoi_hoc');

  router.get('/attempts/:id/violations', ...learner, async (req, res) => {
    res.json(await service.violationsOf(currentUser(res), String(req.params.id)));
  });

  return router;
}
