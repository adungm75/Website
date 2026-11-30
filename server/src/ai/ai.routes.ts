import {
  chatMessageSchema,
  generateQuestionsSchema,
  normalizeDraftSchema,
  regenerateQuestionSchema,
  type ChatStreamEvent,
} from '@app/shared';
import { Router, type Response } from 'express';
import { currentUser, type Authz } from '../common/authz';
import { AppError } from '../common/errors';
import type { Logger } from '../common/logger';
import type { AiService } from './ai.service';

/** Writes one server-sent event. */
function send(res: Response, { event, data }: ChatStreamEvent): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** The AI assistant is for teachers and administrators only; learners get 403 (US-46). */
export function createAiRouter(deps: {
  service: AiService;
  authz: Authz;
  logger: Pick<Logger, 'error'>;
}): Router {
  const { service, authz, logger } = deps;
  const router = Router();
  const staff = authz.requireRole('nguoi_day', 'quan_tri');

  router.get('/ai/usage', ...staff, async (_req, res) => {
    res.json(await service.usage(currentUser(res)));
  });
  router.post('/ai/generate', ...staff, async (req, res) => {
    const input = generateQuestionsSchema.parse(req.body);
    res.status(201).json(await service.generate(currentUser(res), input));
  });
  router.post('/ai/drafts/:id/regenerate', ...staff, async (req, res) => {
    const input = regenerateQuestionSchema.parse(req.body);
    res.json(await service.regenerate(currentUser(res), String(req.params.id), input));
  });

  router.post('/ai/normalize', ...staff, async (req, res) => {
    const { draftId } = normalizeDraftSchema.parse(req.body);
    res.json(await service.normalize(currentUser(res), draftId));
  });

  router.get('/ai/sessions', ...staff, async (_req, res) => {
    res.json(await service.listSessions(currentUser(res)));
  });
  router.post('/ai/sessions', ...staff, async (_req, res) => {
    res.status(201).json(await service.createSession(currentUser(res)));
  });
  router.get('/ai/sessions/:id', ...staff, async (req, res) => {
    res.json(await service.getSession(currentUser(res), String(req.params.id)));
  });

  /**
   * The answer streams as server-sent events: `delta` pieces, then `done` with the usage. An
   * error before the first piece (quota, provider unavailable) is an ordinary JSON error; one
   * after it is an `error` event, since the status line is already sent.
   */
  router.post('/ai/sessions/:id/chat', ...staff, async (req, res) => {
    const { message } = chatMessageSchema.parse(req.body);
    const user = currentUser(res);
    // The teacher closed the page: stop asking the provider.
    const leave = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) leave.abort();
    });
    const chat = await service.chat(user, String(req.params.id), message, leave.signal);
    const iterator = chat.pieces[Symbol.asyncIterator]();
    let next = await iterator.next();

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    try {
      while (!next.done) {
        send(res, { event: 'delta', data: { text: next.value } });
        next = await iterator.next();
      }
      send(res, { event: 'done', data: { usage: await chat.usage() } });
    } catch (error) {
      // An AppError is already said to the teacher; anything else is a fault worth a log line.
      if (!(error instanceof AppError) && !leave.signal.aborted) {
        logger.error({ err: error }, 'AI chat stream failed');
      }
      if (!leave.signal.aborted) {
        send(res, {
          event: 'error',
          data: {
            message:
              error instanceof AppError
                ? error.message
                : 'Trợ lý AI dừng giữa chừng. Hãy gửi lại câu hỏi.',
          },
        });
      }
    }
    res.end();
  });

  return router;
}
