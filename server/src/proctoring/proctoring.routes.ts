import { dismissViolationSchema, extraTimeSchema, reopenAttemptSchema } from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { MonitorService } from './monitor.service';
import type { ProctoringService } from './proctoring.service';
import type { TeacherActionsService } from './teacher-actions.service';

/** Proctoring over HTTP (section 9.1 "Giám sát"); browser events come over the socket. */
export function createProctoringRouter(deps: {
  service: ProctoringService;
  monitor: MonitorService;
  actions: TeacherActionsService;
  authz: Authz;
}): Router {
  const { service, monitor, actions, authz } = deps;
  const router = Router();
  const learner = authz.requireRole('nguoi_hoc');
  const staff = authz.requireRole('nguoi_day', 'quan_tri');

  // G8 (US-34): the teacher of the class, or an administrator.
  router.get('/sessions/:id/monitor', ...staff, async (req, res) => {
    res.json(await monitor.snapshot(currentUser(res), String(req.params.id)));
  });
  router.get('/monitor/attempts/:id/violations', ...staff, async (req, res) => {
    res.json(await monitor.violationsOf(currentUser(res), String(req.params.id)));
  });

  // US-36: what the teacher does about it.
  router.post('/violations/:id/dismiss', ...staff, async (req, res) => {
    const input = dismissViolationSchema.parse(req.body);
    res.json(await actions.dismiss(currentUser(res), String(req.params.id), input));
  });
  router.post('/attempts/:id/reopen', ...staff, async (req, res) => {
    const input = reopenAttemptSchema.parse(req.body);
    res.json(await actions.reopen(currentUser(res), String(req.params.id), input));
  });
  router.post('/attempts/:id/extra-time', ...staff, async (req, res) => {
    const input = extraTimeSchema.parse(req.body);
    res.json(await actions.extraTime(currentUser(res), String(req.params.id), input));
  });

  router.get('/attempts/:id/violations', ...learner, async (req, res) => {
    res.json(await service.violationsOf(currentUser(res), String(req.params.id)));
  });

  return router;
}
