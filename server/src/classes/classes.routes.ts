import {
  addHomeClassSchema,
  MAX_ROSTER_FILE_BYTES,
  classQuerySchema,
  createClassSchema,
  joinClassSchema,
  updateClassSchema,
} from '@app/shared';
import express, { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import { AppError } from '../common/errors';
import type { ClassesService } from './classes.service';

export function createClassesRouter(deps: { service: ClassesService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');
  const learner = authz.requireRole('nguoi_hoc');

  router.post('/classes/join', ...learner, async (req, res) => {
    const { code } = joinClassSchema.parse(req.body);
    res.json(await service.join(currentUser(res), code));
  });
  router.get('/me/classes', ...learner, async (_req, res) => {
    res.json(await service.listMyClasses(currentUser(res)));
  });

  router.get('/classes', ...staff, async (req, res) => {
    const { termId } = classQuerySchema.parse(req.query);
    res.json(
      (await service.listClasses(currentUser(res), termId)).filter(
        (row) => row.archived === (req.query.archived === 'true'),
      ),
    );
  });
  // Classes belong to the people who teach them (section 8.2): administrators manage, not own.
  router.post('/classes', ...staff, async (req, res) => {
    res
      .status(201)
      .json(await service.createClass(currentUser(res), createClassSchema.parse(req.body)));
  });
  router.post('/classes/:id/archive', ...staff, async (req, res) => {
    await service.setArchived(currentUser(res), String(req.params.id), true);
    res.sendStatus(204);
  });
  router.post('/classes/:id/restore', ...staff, async (req, res) => {
    await service.setArchived(currentUser(res), String(req.params.id), false);
    res.sendStatus(204);
  });
  router.get('/classes/teachers', ...authz.requireRole('quan_tri'), async (_req, res) => {
    res.json(await service.teachers());
  });
  router.get('/classes/:id', ...staff, async (req, res) => {
    res.json(await service.getClass(currentUser(res), String(req.params.id)));
  });
  router.patch('/classes/:id', ...staff, async (req, res) => {
    const changes = updateClassSchema.parse(req.body);
    res.json(await service.updateClass(currentUser(res), String(req.params.id), changes));
  });
  router.delete('/classes/:id', ...staff, async (req, res) => {
    await service.deleteClass(currentUser(res), String(req.params.id));
    res.status(204).end();
  });
  router.delete('/classes/:id/members/:userId', ...staff, async (req, res) => {
    await service.removeMember(currentUser(res), String(req.params.id), String(req.params.userId));
    res.status(204).end();
  });

  // The class list travels as the raw bytes of the .xlsx file: no multipart parser needed.
  router.post(
    '/classes/:id/members/import',
    ...staff,
    express.raw({ type: () => true, limit: MAX_ROSTER_FILE_BYTES }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Vui lòng chọn file danh sách.');
      }
      res.json(await service.importMembers(currentUser(res), String(req.params.id), req.body));
    },
  );
  router.post('/classes/:id/members/home-class', ...staff, async (req, res) => {
    const { homeClass } = addHomeClassSchema.parse(req.body);
    res.json(await service.addHomeClass(currentUser(res), String(req.params.id), homeClass));
  });
  router.get('/home-classes', ...staff, async (_req, res) => {
    res.json(await service.listHomeClasses());
  });

  return router;
}
