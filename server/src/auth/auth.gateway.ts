import { emailSignUpSchema, normalizePhoneNumber } from '@app/shared';
import { createHash, randomBytes } from 'node:crypto';
import type { Env } from '../common/env';
import { AppError } from '../common/errors';
import { attemptKey, lockedError, tooManySendsError, type AttemptLimiter } from './attempt-limiter';
import { isWrongCode, translateAuthError } from './auth-errors';
import type { AuthRepository } from './auth.repository';
import type { SignUpClaims } from './sign-up-claims';
import type { Auth } from './better-auth';
import type { Realtime } from '../realtime/relay';

export interface AuthGatewayRequest {
  method: string;
  /** Path and query string, starting with `/api/auth`. */
  url: string;
  headers: Headers;
  /** Parsed JSON body, if any. */
  body: unknown;
}

const BASE_PATH = '/api/auth';

interface PathRule {
  identifier: 'email' | 'phoneNumber';
  /**
   * `password` and `code` count failures; `send` counts every request that mails or texts a
   * code, so nobody can use the system to flood an address or a number.
   */
  guard?: 'password' | 'code' | 'send';
}

const RULES: Record<string, PathRule> = {
  '/sign-up/email': { identifier: 'email', guard: 'send' },
  '/sign-in/email': { identifier: 'email', guard: 'password' },
  '/email-otp/send-verification-otp': { identifier: 'email', guard: 'send' },
  '/email-otp/verify-email': { identifier: 'email', guard: 'code' },
  '/email-otp/request-password-reset': { identifier: 'email', guard: 'send' },
  '/email-otp/reset-password': { identifier: 'email', guard: 'code' },
  '/sign-in/phone-number': { identifier: 'phoneNumber', guard: 'password' },
  '/phone-number/send-otp': { identifier: 'phoneNumber', guard: 'send' },
  '/phone-number/request-password-reset': { identifier: 'phoneNumber', guard: 'send' },
  '/phone-number/reset-password': { identifier: 'phoneNumber', guard: 'code' },
};

const json = (body: unknown) => Response.json(body);

/** Ties a sign-up to the browser that made it, until its mailed code comes back. */
const CLAIM_COOKIE = 'signup_claim';
/**
 * How long a sign-up waits for its code. Longer than one mailed code, so asking for a fresh
 * code keeps the password; once it has passed, the sign-up has to be made again.
 */
export const CLAIM_TTL_SECONDS = 24 * 60 * 60;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

function cookieValue(headers: Headers, name: string): string | undefined {
  for (const part of (headers.get('cookie') ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return undefined;
}

/**
 * The only door to Better Auth's own endpoints (`/api/auth/*`). It adds what the library does
 * not do the way section 8.1 and section 9 ask:
 *  - identifiers are normalised (lower-case e-mail, E.164 phone number);
 *  - wrong passwords and wrong codes are counted per account and lock it for a while;
 *  - errors leave in the API's own shape with a Vietnamese message;
 *  - signing up never tells whether an address already has an account;
 *  - an e-mail sign-up changes an account nobody owns only once its code comes back (ADR 0008).
 */
export class AuthGateway {
  private readonly secureCookie: boolean;

  constructor(
    private readonly auth: Auth,
    private readonly env: Pick<Env, 'APP_URL'>,
    private readonly limiter: AttemptLimiter,
    private readonly claims: SignUpClaims,
    private readonly repository: AuthRepository,
    private readonly realtime: Pick<Realtime, 'endSession'>,
  ) {
    this.secureCookie = env.APP_URL.startsWith('https:');
  }

  /** @throws AppError for every failure, so the error middleware words the answer. */
  async handle(request: AuthGatewayRequest): Promise<Response> {
    const path = new URL(request.url, this.env.APP_URL).pathname.slice(BASE_PATH.length);
    if (request.method === 'POST' && path === '/sign-out') return this.signOut(request);
    const rule = request.method === 'POST' ? RULES[path] : undefined;
    if (!rule) return this.unwrap(await this.forward(request, request.body));

    if (path === '/sign-up/email') return this.signUpWithEmail(request);

    const body = { ...(request.body as Record<string, unknown> | null) };
    const identifier = this.normalise(rule, body);
    if (rule.guard === 'send') {
      if (identifier) this.countSend(identifier);
      return this.unwrap(await this.forward(request, body));
    }
    const verifying = path === '/email-otp/verify-email' && identifier !== undefined;
    // Read before the library marks the address verified, and before the check below, so that
    // nothing is awaited between checking the limit and holding a place in it.
    const unowned = verifying ? await this.isUnowned(identifier) : false;

    const key = rule.guard && identifier ? attemptKey(rule.guard, identifier) : undefined;
    if (key) {
      const state = this.limiter.check(key);
      if (state.blocked) throw lockedError(state.retryAfterMs);
    }
    const release = key ? this.limiter.hold(key) : undefined;

    let response: Response;
    try {
      response = await this.forward(request, body);
      if (key) await this.settle(rule, key, response);
    } finally {
      release?.();
    }
    if (verifying && response.ok) await this.settleClaims(identifier, request.headers, unowned);
    return this.unwrap(response);
  }

  /** Replaces the identifier in the body by its normal form and returns it. */
  private normalise(rule: PathRule, body: Record<string, unknown>): string | undefined {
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

  /** Signs out, then closes the sockets of that login so no tab keeps receiving its events. */
  private async signOut(request: AuthGatewayRequest): Promise<Response> {
    const session = await this.auth.api.getSession({ headers: request.headers });
    const response = this.unwrap(await this.forward(request, request.body));
    if (session) this.realtime.endSession(session.session.id);
    return response;
  }

  private async forward(request: AuthGatewayRequest, body: unknown): Promise<Response> {
    const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
    const headers = new Headers(request.headers);
    if (hasBody) headers.set('content-type', 'application/json');
    return this.auth.handler(
      new Request(new URL(request.url, this.env.APP_URL), {
        method: request.method,
        headers,
        body: hasBody ? JSON.stringify(body ?? {}) : undefined,
      }),
    );
  }

  /** Counts one more code asked for `identifier`; throws once the limit is reached. */
  private countSend(identifier: string): void {
    const key = attemptKey('send', identifier);
    const state = this.limiter.check(key);
    if (state.blocked) throw tooManySendsError(state.retryAfterMs);
    this.limiter.recordFailure(key);
  }

  /** Throws the translated error of a failed library answer; passes everything else on. */
  private async unwrap(response: Response): Promise<Response> {
    if (response.status < 400) return response;
    throw translateAuthError(response.status, await response.json().catch(() => null));
  }

  /**
   * Sign-up answers `{ status: true }` whatever happens to the address. An account nobody owns
   * yet (never verified, or a class-list row with no way to sign in) is left untouched: the new
   * name and password wait as a claim tied to this browser and are applied only when the code
   * mailed to the address comes back (ADR 0008). Whoever only knows an address can neither put
   * a password on someone else's account nor spoil a class-list row.
   */
  private async signUpWithEmail(request: AuthGatewayRequest): Promise<Response> {
    const input = emailSignUpSchema.parse(request.body);
    this.countSend(input.email);
    const existing = await this.repository.findUserByEmail(input.email);
    const pending =
      existing?.emailVerified === true &&
      (await this.repository.listAccounts(existing.id)).length === 0;
    if (existing?.emailVerified && !pending) {
      await this.unwrap(await this.forward(request, input)); // already owned: the library stays silent
      return json({ status: true });
    }

    const token = randomBytes(32).toString('base64url');
    const { password } = await this.auth.$context;
    this.claims.save(input.email, {
      tokenHash: sha256(token),
      passwordHash: await password.hash(input.password),
      name: input.name,
      keepName: pending,
    });
    if (existing) {
      await this.auth.api.sendVerificationOTP({
        body: { email: input.email, type: 'email-verification' },
      });
    } else {
      await this.unwrap(await this.forward(request, input));
    }
    const cookie = [
      `${CLAIM_COOKIE}=${token}`,
      'Path=/api/auth',
      `Max-Age=${CLAIM_TTL_SECONDS}`,
      'HttpOnly',
      'SameSite=Lax',
      ...(this.secureCookie ? ['Secure'] : []),
    ].join('; ');
    return Response.json({ status: true }, { headers: { 'Set-Cookie': cookie } });
  }

  /** True when nobody owns the account yet: never verified, or a class-list row (ADR 0008). */
  private async isUnowned(email: string): Promise<boolean> {
    const user = await this.repository.findUserByEmail(email);
    if (!user) return false;
    if (!user.emailVerified) return true;
    return (await this.repository.listAccounts(user.id)).length === 0;
  }

  /**
   * After the mailed code confirmed an account nobody owned: its password is the one of a
   * sign-up claim, or none. The browser that signed up gets its own; a single claim means no
   * contest (the code was read on another device). Otherwise, also when every claim has expired,
   * nobody can tell whose the stored password is, so it goes; the person is signed in by the
   * code and can set a password later.
   */
  private async settleClaims(email: string, headers: Headers, unowned: boolean): Promise<void> {
    const waiting = this.claims.take(email);
    if (!unowned) return;
    const user = await this.repository.findUserByEmail(email);
    if (!user) return;
    const token = cookieValue(headers, CLAIM_COOKIE);
    const mine = token ? waiting.find((claim) => claim.tokenHash === sha256(token)) : undefined;
    const chosen = mine ?? (waiting.length === 1 ? waiting[0] : undefined);
    if (!chosen) {
      await this.repository.deleteCredential(user.id);
      return;
    }
    await this.repository.setCredentialPassword(user.id, chosen.passwordHash);
    if (!chosen.keepName) await this.repository.updateProfile(user.id, { name: chosen.name });
  }

  /** Resets the count after a success and adds a failure when the answer was a wrong secret. */
  private async settle(rule: PathRule, key: string, response: Response): Promise<void> {
    if (response.ok) {
      this.limiter.reset(key);
      return;
    }
    const failed =
      rule.guard === 'password'
        ? response.status === 401
        : isWrongCode(
            await response
              .clone()
              .json()
              .catch(() => null),
          );
    if (failed) this.limiter.recordFailure(key);
  }
}
