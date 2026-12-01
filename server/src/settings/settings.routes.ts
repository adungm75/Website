import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { SettingsService } from './settings.service';

/** Q3 (US-51) for administrators; the session defaults for whoever schedules sessions. */
export function createSettingsRouter(deps: { service: SettingsService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const admin = authz.requireRole('quan_tri');
  const staff = authz.requireRole('nguoi_day', 'quan_tri');

  router.get('/session-defaults', ...staff, async (_req, res) => {
    res.json(await service.sessionDefaults());
  });

  router.get('/admin/proctoring-defaults', ...admin, async (_req, res) => {
    res.json(await service.proctoringDefaults());
  });
  router.patch('/admin/proctoring-defaults', ...admin, async (req, res) => {
    res.json(await service.updateProctoringDefaults(currentUser(res), req.body));
  });
  router.get('/admin/ai-settings', ...admin, async (_req, res) => {
    res.json(await service.aiSettings());
  });
  router.patch('/admin/ai-settings', ...admin, async (req, res) => {
    res.json(await service.updateAiSettings(currentUser(res), req.body));
  });
  router.get('/admin/audit-log', ...admin, async (req, res) => {
    res.json(await service.auditLog(req.query as Record<string, string>));
  });

  return router;
}
