import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { createAcademicRouter } from './academic/academic.routes';
import { createAuthRouter } from './auth/auth.routes';
import { createClassesRouter } from './classes/classes.routes';
import { createAttemptsRouter } from './attempts/attempts.routes';
import { createExamsRouter } from './exams/exams.routes';
import { createSessionsRouter } from './exams/sessions.routes';
import { createNotificationsRouter } from './notifications/notifications.routes';
import { createProctoringRouter } from './proctoring/proctoring.routes';
import { createPushRouter } from './push/push.routes';
import { createQuestionsRouter } from './questions/questions.routes';
import { createImportsRouter } from './imports/imports.routes';
import { createAiRouter } from './ai/ai.routes';
import { createErrorHandler, notFoundHandler } from './common/error-middleware';
import { loggedUrl } from './common/logger';
import { createDeletionRouter } from './deletion/deletion.routes';
import { createConsentRouter } from './consent/consent.routes';
import { createReportsRouter } from './reports/reports.routes';
import { createSettingsRouter } from './settings/settings.routes';
import type { Container } from './container';
import { createSystemRouter } from './system/system.routes';

export function createApp(container: Container): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind Caddy, `req.ip` (sign-in rate limits) must be the learner's, not the proxy's.
  if (container.env.TRUST_PROXY) app.set('trust proxy', container.env.TRUST_PROXY);
  app.use(helmet());
  app.use(
    pinoHttp({
      logger: container.logger,
      // Health probes arrive every few seconds; logging them would drown everything else.
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      // One short line per request: no headers, so cookies and tokens never reach the logs.
      serializers: {
        // A photo link carries its signature in the query (US-39): never written to the log.
        req: (req: { method: string; url: string }) => ({
          method: req.method,
          url: loggedUrl(req.url),
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  const api = Router();
  api.use(createSystemRouter(container.system));
  api.use(
    createAuthRouter({
      service: container.auth,
      gateway: container.authGateway,
      authz: container.authz,
    }),
  );
  api.use(createAcademicRouter({ service: container.academic, authz: container.authz }));
  api.use(createClassesRouter({ service: container.classes, authz: container.authz }));
  api.use(createQuestionsRouter({ service: container.questions, authz: container.authz }));
  api.use(
    createImportsRouter({
      service: container.imports,
      drafts: container.drafts,
      authz: container.authz,
    }),
  );
  api.use(
    createAiRouter({ service: container.ai, authz: container.authz, logger: container.logger }),
  );
  api.use(createExamsRouter({ service: container.exams, authz: container.authz }));
  api.use(
    createSessionsRouter({
      service: container.sessions,
      attempts: container.attempts,
      authz: container.authz,
      logger: container.logger,
    }),
  );
  api.use(
    createAttemptsRouter({
      service: container.attempts,
      results: container.results,
      authz: container.authz,
    }),
  );
  api.use(
    createProctoringRouter({
      service: container.proctoring,
      monitor: container.monitor,
      actions: container.teacherActions,
      evidence: container.evidence,
      authz: container.authz,
    }),
  );
  api.use(createDeletionRouter({ service: container.deletion, authz: container.authz }));
  api.use(createConsentRouter({ service: container.consent, authz: container.authz }));
  api.use(createReportsRouter({ service: container.reports, authz: container.authz }));
  api.use(createSettingsRouter({ service: container.settings, authz: container.authz }));
  api.use(createPushRouter({ service: container.push, authz: container.authz }));
  api.use(createNotificationsRouter({ service: container.notifications, authz: container.authz }));
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(createErrorHandler(container.logger));
  return app;
}
