import { grantConsentSchema } from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { ConsentService } from './consent.service';

/** The learner's own proctoring consent (US-40; C2 and H3). */
export function createConsentRouter(deps: { service: ConsentService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const learner = authz.requireRole('nguoi_hoc');

  router.get('/me/consent', ...learner, async (_req, res) => {
    res.json(await service.status(currentUser(res)));
  });
  router.post('/me/consent', ...learner, async (req, res) => {
    const { version } = grantConsentSchema.parse(req.body);
    res.json(await service.grant(currentUser(res), version));
  });
  router.post('/me/consent/withdraw', ...learner, async (_req, res) => {
    res.json(await service.withdraw(currentUser(res)));
  });

  return router;
}
