import { emailSignUpSchema, normalizePhoneNumber } from '@app/shared';
import type { Env } from '../common/env';
import { AppError } from '../common/errors';
import { attemptKey, lockedError, type AttemptLimiter } from './attempt-limiter';
import { isWrongCode, translateAuthError } from './auth-errors';
import type { AuthRepository } from './auth.repository';
import type { Auth } from './better-auth';

export interface AuthGatewayRequest {
  method: string;
  /** Path and query string, starting with `/api/auth`. */
  url: string;
  headers: Headers;
  /** Parsed JSON body, if any. */
  body: unknown;
}

/**
 * The only door to Better Auth's own endpoints (`/api/auth/*`). It adds what the library does
 * not do the way section 8.1 and section 9 ask:
 *  - identifiers are normalised (lower-case e-mail, E.164 phone number);
 *  - wrong passwords and wrong codes are counted per account and lock it for a while;
 *  - errors leave in the API's own shape with a Vietnamese message;
 *  - signing up never tells whether an address already has an account.
 */
export interface AuthGateway {
  /** @throws AppError for every failure, so the error middleware words the answer. */
  handle(request: AuthGatewayRequest): Promise<Response>;
}

const BASE_PATH = '/api/auth';

interface PathRule {
  identifier: 'email' | 'phoneNumber';
  /** Which kind of failure counts against the identifier. */
  guard?: 'password' | 'code';
}

const RULES: Record<string, PathRule> = {
  '/sign-up/email': { identifier: 'email' },
  '/sign-in/email': { identifier: 'email', guard: 'password' },
  '/email-otp/send-verification-otp': { identifier: 'email' },
  '/email-otp/verify-email': { identifier: 'email', guard: 'code' },
  '/email-otp/request-password-reset': { identifier: 'email' },
  '/email-otp/reset-password': { identifier: 'email', guard: 'code' },
  '/sign-in/phone-number': { identifier: 'phoneNumber', guard: 'password' },
  '/phone-number/send-otp': { identifier: 'phoneNumber' },
  '/phone-number/request-password-reset': { identifier: 'phoneNumber' },
  '/phone-number/reset-password': { identifier: 'phoneNumber', guard: 'code' },
};

const json = (body: unknown) => Response.json(body);

export function createAuthGateway(deps: {
  auth: Auth;
  env: Pick<Env, 'APP_URL'>;
  limiter: AttemptLimiter;
  repository: AuthRepository;
}): AuthGateway {
  const { auth, limiter, repository } = deps;

  /** Replaces the identifier in the body by its normal form and returns it. */
  function normalise(rule: PathRule, body: Record<string, unknown>): string | undefined {
    const raw = body[rule.identifier];
    if (typeof raw !== 'string') return undefined; // the library reports the missing field
    if (rule.identifier === 'email') {
      body.email = raw.trim().toLowerCase();
      return body.email as string;
    }
    const phone = normalizePhoneNumber(raw);
    if (!phone) throw new AppError(400, 'INVALID_PHONE_NUMBER', 'Số điện thoại không hợp lệ.');
    body.phoneNumber = phone;
    return phone;
  }

  async function forward(request: AuthGatewayRequest, body: unknown): Promise<Response> {
    const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
    const headers = new Headers(request.headers);
    if (hasBody) headers.set('content-type', 'application/json');
    const response = await auth.handler(
      new Request(new URL(request.url, deps.env.APP_URL), {
        method: request.method,
        headers,
        body: hasBody ? JSON.stringify(body ?? {}) : undefined,
      }),
    );
    return response;
  }

  /** Throws the translated error of a failed library answer; passes everything else on. */
  async function unwrap(response: Response): Promise<Response> {
    if (response.status < 400) return response;
    throw translateAuthError(response.status, await response.json().catch(() => null));
  }

  /**
   * Sign-up answers `{ status: true }` whatever happens to the address, and an account that
   * was never verified does not belong to anyone yet: a later sign-up takes it over with its
   * own name and password. Otherwise whoever typed an address first could keep a password on
   * the account its real owner later confirms.
   */
  async function signUpWithEmail(request: AuthGatewayRequest): Promise<Response> {
    const input = emailSignUpSchema.parse(request.body);
    const existing = await repository.findUserByEmail(input.email);
    if (existing && !existing.emailVerified) {
      const { password } = await auth.$context;
      await repository.setCredentialPassword(existing.id, await password.hash(input.password));
      await repository.updateProfile(existing.id, { name: input.name });
      await auth.api.sendVerificationOTP({
        body: { email: input.email, type: 'email-verification' },
      });
    } else {
      await unwrap(await forward(request, input));
    }
    return json({ status: true });
  }

  return {
    async handle(request) {
      const path = new URL(request.url, deps.env.APP_URL).pathname.slice(BASE_PATH.length);
      const rule = request.method === 'POST' ? RULES[path] : undefined;
      if (!rule) return unwrap(await forward(request, request.body));

      if (path === '/sign-up/email') return signUpWithEmail(request);

      const body = { ...(request.body as Record<string, unknown> | null) };
      const identifier = normalise(rule, body);
      const key = rule.guard && identifier ? attemptKey(rule.guard, identifier) : undefined;
      if (key) {
        const state = limiter.check(key);
        if (state.blocked) throw lockedError(state.retryAfterMs);
      }

      const response = await forward(request, body);
      if (key) {
        if (response.ok) {
          limiter.reset(key);
        } else {
          const failed =
            rule.guard === 'password'
              ? response.status === 401
              : isWrongCode(
                  await response
                    .clone()
                    .json()
                    .catch(() => null),
                );
          if (failed) limiter.recordFailure(key);
        }
      }
      return unwrap(response);
    },
  };
}
