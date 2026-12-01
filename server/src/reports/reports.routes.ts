import { reportQuerySchema } from '@app/shared';
import { Router } from 'express';
import { currentUser, type Authz } from '../common/authz';
import type { ReportsService } from './reports.service';

const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** G9 (US-50): results, statistics and the Excel export, for teachers and administrators. */
export function createReportsRouter(deps: { service: ReportsService; authz: Authz }): Router {
  const { service, authz } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');

  router.get('/sessions/:id/results', ...staff, async (req, res) => {
    res.json(await service.sessionResults(currentUser(res), String(req.params.id)));
  });
  router.get('/sessions/:id/results.xlsx', ...staff, async (req, res) => {
    const { name, file } = await service.resultsFile(currentUser(res), String(req.params.id));
    res.type(XLSX_CONTENT_TYPE).attachment(name).send(file);
  });
  router.get('/reports', ...staff, async (req, res) => {
    const { termId, classId } = reportQuerySchema.parse(req.query);
    res.json(await service.termReport(currentUser(res), termId, classId));
  });

  return router;
}
