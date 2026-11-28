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
  /** The login session behind the request (`PHIEN_DANG_NHAP.id`). */
  sessionId?: string;
}

/** Resolves the session cookie of a request; implemented by the auth module. */
export type Authenticate = (headers: Headers) => Promise<SessionUser | null>;

/** Copies Node's header object into the `Headers` type the auth library works with. */
export function toWebHeaders(nodeHeaders: Record<string, string | string[] | undefined>): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(nodeHeaders)) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
    else if (value !== undefined) headers.set(name, value);
  }
  return headers;
}

/** Express middleware that checks who is calling (section 9: role and ownership checks). */
export class Authz {
  constructor(private readonly authenticate: Authenticate) {}

  /** 401 unless the request carries a valid session. */
  readonly requireAuth: RequestHandler = async (req, res, next) => {
    const user = await this.authenticate(toWebHeaders(req.headers));
    if (!user) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Bạn cần đăng nhập để tiếp tục.');
    }
    res.locals.user = user;
    next();
  };

  /** 401 without a session, 403 when the role is not one of `roles`. */
  requireRole(...roles: Role[]): RequestHandler[] {
    return [
      this.requireAuth,
      (_req, res, next) => {
        if (!roles.includes(currentUser(res).role)) {
          throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện việc này.');
        }
        next();
      },
    ];
  }
}

/** The user put on the response by `requireAuth`; only call it behind that middleware. */
export function currentUser(res: Response): SessionUser {
  return res.locals.user as SessionUser;
}
