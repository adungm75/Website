import type { Role } from '@app/shared';
import type { RequestHandler, Response } from 'express';
import { AppError } from './errors';

/** The signed-in user as every module sees it. */
export interface SessionUser {
  id: string;
  name: string;
  email: string | null;
  emailVerified: boolean;
  phoneNumber: string | null;
  role: Role;
  code: string | null;
  homeClass: string | null;
  birthDate: Date | null;
}

/** Resolves the session cookie of a request; implemented by the auth module. */
export type Authenticate = (headers: Headers) => Promise<SessionUser | null>;

export interface Authz {
  /** 401 unless the request carries a valid session. */
  requireAuth: RequestHandler;
  /** 401 without a session, 403 when the role is not one of `roles`. */
  requireRole(...roles: Role[]): RequestHandler[];
}

/** Copies Node's header object into the `Headers` type the auth library works with. */
export function toWebHeaders(nodeHeaders: Record<string, string | string[] | undefined>): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(nodeHeaders)) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
    else if (value !== undefined) headers.set(name, value);
  }
  return headers;
}

export function createAuthz(authenticate: Authenticate): Authz {
  const requireAuth: RequestHandler = async (req, res, next) => {
    const user = await authenticate(toWebHeaders(req.headers));
    if (!user) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Bạn cần đăng nhập để tiếp tục.');
    }
    res.locals.user = user;
    next();
  };

  return {
    requireAuth,
    requireRole(...roles) {
      return [
        requireAuth,
        (_req, res, next) => {
          if (!roles.includes(currentUser(res).role)) {
            throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện việc này.');
          }
          next();
        },
      ];
    },
  };
}

/** The user put on the response by `requireAuth`; only call it behind that middleware. */
export function currentUser(res: Response): SessionUser {
  return res.locals.user as SessionUser;
}
