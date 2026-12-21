import { dismissViolationSchema, extraTimeSchema, reopenAttemptSchema } from '@app/shared';
import { EVIDENCE_MAX_BYTES } from '@app/shared';
import express, { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { EvidenceService } from './evidence.service';
import type { MonitorService } from './monitor.service';
import type { ProctoringService } from './proctoring.service';
import type { TeacherActionsService } from './teacher-actions.service';

/** Proctoring over HTTP (section 9.1 "Giám sát"); browser events come over the socket. */
export function createProctoringRouter(deps: {
  service: ProctoringService;
  monitor: MonitorService;
  actions: TeacherActionsService;
  evidence: EvidenceService;
  authz: Authz;
}): Router {
  const { service, monitor, actions, evidence, authz } = deps;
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

  // US-39: the photo of a violation, sent by the exam page as a bare JPEG body.
  router.post(
    '/attempts/:id/violations/:vid/evidence',
    ...learner,
    // A little over the limit, so the service says "100 KB" rather than a generic message.
    express.raw({ type: () => true, limit: EVIDENCE_MAX_BYTES + 1024 }),
    async (req, res) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      await evidence.upload(
        currentUser(res),
        String(req.params.id),
        String(req.params.vid),
        bytes,
        req.get('X-Exam-Tab'),
      );
      res.status(204).end();
    },
  );
  router.get('/evidence/:vid', authz.requireAuth, async (req, res) => {
    res.json(await evidence.link(currentUser(res), String(req.params.vid)));
  });
  // The link itself is the permission (10 minutes), so an <img> can load it.
  router.get('/evidence/:vid/image', async (req, res) => {
    const { bytes, maxAgeSeconds } = await evidence.open(
      String(req.params.vid),
      String(req.query.exp ?? ''),
      String(req.query.sig ?? ''),
    );
    res
      .set({
        'Content-Type': 'image/jpeg',
        'Cache-Control': `private, max-age=${maxAgeSeconds}`,
        'Cross-Origin-Resource-Policy': 'same-origin',
      })
      .send(bytes);
  });

  return router;
}
