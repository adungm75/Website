import {
  adminUserQuerySchema,
  changeRoleSchema,
  phoneSignUpSchema,
  updateProfileSchema,
} from '@app/shared';
import { Router, type Request, type Response } from 'express';
import { currentUser, toWebHeaders, type Authz } from '../common/authz';
import { AppError } from '../common/errors';
import type { AuthGateway } from './auth.gateway';
import type { AuthService } from './auth.service';

/** Headers that describe the transport of the library's answer, not its content. */
const HOP_HEADERS = new Set([
  'content-length',
  'content-encoding',
  'transfer-encoding',
  'connection',
]);

/** Writes a fetch-style `Response` (as produced by the sign-in library) to Express. */
async function sendWebResponse(res: Response, response: globalThis.Response): Promise<void> {
  res.status(response.status);
  response.headers.forEach((value, name) => {
    if (name !== 'set-cookie' && !HOP_HEADERS.has(name)) res.setHeader(name, value);
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) res.setHeader('Set-Cookie', cookies);
  res.send(Buffer.from(await response.arrayBuffer()));
}

/** Tells well-behaved clients how long an account stays locked. */
function setRetryAfter(res: Response, error: unknown): void {
  if (!(error instanceof AppError) || error.status !== 429) return;
  const seconds = (error.details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds;
  if (seconds) res.set('Retry-After', String(seconds));
}

export function createAuthRouter(deps: {
  service: AuthService;
  gateway: AuthGateway;
  authz: Authz;
}): Router {
  const { service, gateway, authz } = deps;
  const router = Router();

  router.get('/config', async (_req, res) => {
    res.json(await service.getPublicConfig());
  });

  router.get('/me', authz.requireAuth, async (_req, res) => {
    res.set('Cache-Control', 'no-store').json(await service.getMe(currentUser(res)));
  });

  router.patch('/me', authz.requireAuth, async (req, res) => {
    const changes = updateProfileSchema.parse(req.body);
    res.json(await service.updateProfile(currentUser(res), changes));
  });

  router.post('/phone/sign-up', async (req, res) => {
    try {
      const cookies = await service.signUpWithPhone(phoneSignUpSchema.parse(req.body));
      res.setHeader('Set-Cookie', cookies);
      res.json({ status: true });
    } catch (error) {
      setRetryAfter(res, error);
      throw error;
    }
  });

  router.get('/admin/users', ...authz.requireRole('quan_tri'), async (req, res) => {
    res.json(await service.listUsers(adminUserQuerySchema.parse(req.query)));
  });

  router.patch('/admin/users/:id/role', ...authz.requireRole('quan_tri'), async (req, res) => {
    const { role } = changeRoleSchema.parse(req.body);
    res.json(await service.changeRole(currentUser(res), String(req.params.id), role));
  });

  // Everything else under /api/auth belongs to the sign-in library.
  router.all('/auth/*path', async (req: Request, res) => {
    const headers = toWebHeaders(req.headers);
    // The body is re-serialised and the URL rebuilt on the public origin.
    for (const name of ['host', 'content-length', 'transfer-encoding', 'connection']) {
      headers.delete(name);
    }
    // Never let a client name its own address: the library reads this header for rate limits.
    headers.set('x-forwarded-for', req.ip ?? '');
    try {
      const response = await gateway.handle({
        method: req.method,
        url: req.originalUrl,
        headers,
        body: req.body,
      });
      await sendWebResponse(res, response);
    } catch (error) {
      setRetryAfter(res, error);
      throw error;
    }
  });

  return router;
}
