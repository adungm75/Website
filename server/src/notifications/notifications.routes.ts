import { markReadSchema } from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { NotificationsService } from './notifications.service';

/** Every signed-in user has their own notifications. */
export function createNotificationsRouter(deps: {
  service: NotificationsService;
  authz: Authz;
}): Router {
  const { service, authz } = deps;
  const router = Router();

  router.get('/notifications', authz.requireAuth, async (_req, res) => {
    res.json(await service.list(currentUser(res).id));
  });
  router.post('/notifications/read', authz.requireAuth, async (req, res) => {
    const { ids } = markReadSchema.parse(req.body ?? {});
    await service.markRead(currentUser(res).id, ids);
    res.status(204).end();
  });

  return router;
}
