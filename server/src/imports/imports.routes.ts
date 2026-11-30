import {
  createExamFromDraftSchema,
  importTextSchema,
  MAX_IMPORT_FILE_BYTES,
  updateDraftSchema,
  XLSX_CONTENT_TYPE,
} from '@app/shared';
import express, { Router } from 'express';
import { z } from 'zod';
import { currentUser, type Authz } from '../common/authz';
import { AppError } from '../common/errors';
import type { DraftsService } from './drafts.service';
import type { ImportsService } from './imports.service';

const TOO_LARGE = `File quá lớn: mỗi file tối đa ${MAX_IMPORT_FILE_BYTES / 1024 / 1024} MB.`;
const readRaw = express.raw({ type: () => true, limit: MAX_IMPORT_FILE_BYTES });

const fileQuerySchema = z.object({
  subjectId: z.string({ error: 'Vui lòng chọn môn học.' }).min(1, 'Vui lòng chọn môn học.'),
  name: z.string({ error: 'Thiếu tên file.' }),
});

/** Importing questions and their drafts are for teachers and administrators only. */
export function createImportsRouter(deps: {
  service: ImportsService;
  drafts: DraftsService;
  authz: Authz;
}): Router {
  const { service, drafts, authz } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');

  router.post('/imports/text', ...staff, async (req, res) => {
    const input = importTextSchema.parse(req.body);
    res.status(201).json(await drafts.fromText(currentUser(res), input));
  });
  // The file travels as its raw bytes, its name and subject in the query: no multipart parser.
  router.post(
    '/imports/file',
    ...staff,
    (req, res, next) => {
      // The parser's own "too large" is said again in the words of the screen.
      readRaw(req, res, (error?: unknown) =>
        next(
          (error as { type?: string } | undefined)?.type === 'entity.too.large'
            ? new AppError(413, 'VALIDATION_ERROR', TOO_LARGE)
            : error,
        ),
      );
    },
    async (req, res) => {
      const query = fileQuerySchema.parse(req.query);
      const file = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      res.status(201).json(await drafts.fromFile(currentUser(res), { ...query, file }));
    },
  );
  router.get('/imports/template.xlsx', ...staff, async (_req, res) => {
    const file = await service.templateFile();
    res.type(XLSX_CONTENT_TYPE).attachment('mau-nhap-de.xlsx').send(file);
  });

  router.get('/drafts', ...staff, async (_req, res) => {
    res.json(await drafts.list(currentUser(res)));
  });
  router.get('/drafts/:id', ...staff, async (req, res) => {
    res.json(await drafts.get(currentUser(res), String(req.params.id)));
  });
  router.patch('/drafts/:id', ...staff, async (req, res) => {
    const input = updateDraftSchema.parse(req.body);
    res.json(await drafts.update(currentUser(res), String(req.params.id), input));
  });
  router.post('/drafts/:id/create-exam', ...staff, async (req, res) => {
    const input = createExamFromDraftSchema.parse(req.body);
    res.status(201).json(await drafts.createExam(currentUser(res), String(req.params.id), input));
  });

  return router;
}
