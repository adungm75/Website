import {
  grantConsentSchema,
  parentAgreeSchema,
  parentRequestSchema,
  parentTokenSchema,
} from '@app/shared';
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

  // US-41: the learner asks a parent; the parent answers through the mailed link, signed out.
  // The token goes in the body so that it never reaches a log.
  router.post('/me/consent/parent', ...learner, async (req, res) => {
    const { email } = parentRequestSchema.parse(req.body);
    res.json(await service.requestParent(currentUser(res), email));
  });
  router.post('/parent-consent/view', async (req, res) => {
    const { token } = parentTokenSchema.parse(req.body);
    res.json(await service.parentLink(token));
  });
  router.post('/parent-consent/agree', async (req, res) => {
    const { token, name, relationship } = parentAgreeSchema.parse(req.body);
    res.json(await service.parentAgree(token, { name, relationship }));
  });

  return router;
}
