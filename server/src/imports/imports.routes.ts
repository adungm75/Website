import { MAX_IMPORT_FILE_BYTES, XLSX_CONTENT_TYPE } from '@app/shared';
import express, { Router } from 'express';
import { type Authz } from '../common/authz';
import { AppError } from '../common/errors';
import type { ImportsService } from './imports.service';

const TOO_LARGE = `File quá lớn: mỗi file tối đa ${MAX_IMPORT_FILE_BYTES / 1024 / 1024} MB.`;
const readRaw = express.raw({ type: () => true, limit: MAX_IMPORT_FILE_BYTES });

/** Importing questions is for teachers and administrators only. */
export function createImportsRouter(deps: { service: ImportsService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');

  // The file travels as its raw bytes, its name in the query: no multipart parser needed.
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
      const name = typeof req.query.name === 'string' ? req.query.name : '';
      const file = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      res.json(await service.readFile(name, file));
    },
  );
  router.get('/imports/template.xlsx', ...staff, async (_req, res) => {
    const file = await service.templateFile();
    res.type(XLSX_CONTENT_TYPE).attachment('mau-nhap-de.xlsx').send(file);
  });

  return router;
}
