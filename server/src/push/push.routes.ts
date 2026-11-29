import { pushSubscriptionSchema, pushUnsubscribeSchema } from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { PushService } from './push.service';

/** Web Push for teachers and administrators (section 9.1). */
export function createPushRouter(deps: { service: PushService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');

  router.get('/push/config', ...staff, (_req, res) => {
    res.json(service.config());
  });
  router.post('/push/subscriptions', ...staff, async (req, res) => {
    const input = pushSubscriptionSchema.parse(req.body);
    await service.subscribe(currentUser(res), input, req.get('user-agent')?.slice(0, 190) ?? null);
    res.status(204).end();
  });
  router.delete('/push/subscriptions', ...staff, async (req, res) => {
    const { endpoint } = pushUnsubscribeSchema.parse(req.body);
    await service.unsubscribe(currentUser(res), endpoint);
    res.status(204).end();
  });

  return router;
}
