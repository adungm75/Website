import {
  createSubjectSchema,
  createTermSchema,
  createYearSchema,
  updateSchoolSchema,
  updateSubjectSchema,
  updateTermSchema,
  updateYearSchema,
} from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { AcademicService } from './academic.service';

export function createAcademicRouter(deps: { service: AcademicService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const admin = authz.requireRole('quan_tri');

  // Pickers: every signed-in user filters by term; subjects are for the people who teach.
  router.get('/terms', authz.requireAuth, async (_req, res) => {
    res.json(await service.listTerms());
  });
  router.get('/subjects', ...authz.requireRole('nguoi_day', 'quan_tri'), async (_req, res) => {
    res.json(await service.listSubjects());
  });

  router.get('/admin/school', ...admin, async (_req, res) => {
    const { schoolName, schoolType } = await service.getSchoolSettings();
    res.json({ schoolName, schoolType });
  });
  router.patch('/admin/school', ...admin, async (req, res) => {
    res.json(await service.updateSchool(currentUser(res), updateSchoolSchema.parse(req.body)));
  });

  router.get('/admin/years', ...admin, async (_req, res) => {
    res.json(await service.listYears());
  });
  router.post('/admin/years', ...admin, async (req, res) => {
    res.status(201).json(await service.createYear(createYearSchema.parse(req.body)));
  });
  router.patch('/admin/years/:id', ...admin, async (req, res) => {
    res.json(await service.updateYear(String(req.params.id), updateYearSchema.parse(req.body)));
  });
  router.delete('/admin/years/:id', ...admin, async (req, res) => {
    await service.deleteYear(String(req.params.id));
    res.status(204).end();
  });

  router.get('/admin/terms', ...admin, async (_req, res) => {
    res.json(await service.listTerms());
  });
  router.post('/admin/terms', ...admin, async (req, res) => {
    res.status(201).json(await service.createTerm(createTermSchema.parse(req.body)));
  });
  router.patch('/admin/terms/:id', ...admin, async (req, res) => {
    res.json(await service.updateTerm(String(req.params.id), updateTermSchema.parse(req.body)));
  });
  router.delete('/admin/terms/:id', ...admin, async (req, res) => {
    await service.deleteTerm(String(req.params.id));
    res.status(204).end();
  });

  router.get('/admin/subjects', ...admin, async (_req, res) => {
    res.json(await service.listSubjects());
  });
  router.post('/admin/subjects', ...admin, async (req, res) => {
    res.status(201).json(await service.createSubject(createSubjectSchema.parse(req.body)));
  });
  router.patch('/admin/subjects/:id', ...admin, async (req, res) => {
    res.json(
      await service.updateSubject(String(req.params.id), updateSubjectSchema.parse(req.body)),
    );
  });
  router.delete('/admin/subjects/:id', ...admin, async (req, res) => {
    await service.deleteSubject(String(req.params.id));
    res.status(204).end();
  });

  return router;
}
