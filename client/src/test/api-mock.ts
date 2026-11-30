import { CONSENT_VERSION, type Me, type PublicConfig } from '@app/shared';
import { vi } from 'vitest';

export interface RecordedCall {
  method: string;
  /** Path with query string, for example `/api/admin/users?page=1`. */
  path: string;
  body: unknown;
}

type Reply = Response | object;
type Handler = Reply | ((call: RecordedCall) => Reply | Promise<Reply>);

/** A failed API answer in the shape the server uses. */
export function apiError(status: number, code: string, message: string, details?: unknown) {
  return Response.json({ error: { code, message, details } }, { status });
}

export const UNAUTHENTICATED = () =>
  apiError(401, 'UNAUTHENTICATED', 'Bạn cần đăng nhập để tiếp tục.');

export const DEFAULT_CONFIG: PublicConfig = {
  schoolType: 'dai_hoc',
  schoolName: 'Trường Đại học Bách khoa – Đại học Đà Nẵng',
  systemName: 'Thi trắc nghiệm',
  signInMethods: ['email', 'phone'],
  devLogin: false,
};

export function makeMe(overrides: Partial<Me> = {}): Me {
  return {
    id: 'user-1',
    name: 'Nguyễn Văn An',
    email: 'an@example.com',
    emailVerified: true,
    phoneNumber: null,
    role: 'nguoi_hoc',
    code: null,
    homeClass: null,
    birthDate: null,
    hasPassword: true,
    linkedProviders: [],
    needsBirthDate: false,
    ...overrides,
  };
}

/**
 * Replaces `fetch` by a table of answers keyed by `"METHOD /api/path"` (without the query
 * string). `GET /api/config`, a signed-out `GET /api/me`, an empty `GET /api/terms` (the
 * term picker of the staff shell) and no notifications (the bell) are answered unless
 * overridden.
 * A call nobody planned for fails loudly with a 500 that names it.
 */
export function mockApi(routes: Record<string, Handler> = {}) {
  const table: Record<string, Handler> = {
    'GET /api/config': DEFAULT_CONFIG,
    'GET /api/me': UNAUTHENTICATED,
    'GET /api/terms': [],
    'GET /api/notifications': { items: [], unread: 0 },
    // A learner who has agreed to proctoring (US-40), unless a test says otherwise.
    'GET /api/me/consent': {
      version: CONSENT_VERSION,
      state: 'dong_y',
      grantedAt: '2026-11-30T01:00:00.000Z',
      withdrawnAt: null,
      parent: {
        state: 'khong_can',
        email: null,
        expiresAt: null,
        granterName: null,
        grantedAt: null,
      },
    },
    ...routes,
  };
  const calls: RecordedCall[] = [];

  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    const call: RecordedCall = {
      method: init?.method ?? 'GET',
      path: url.pathname + url.search,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);

    const handler = table[`${call.method} ${url.pathname}`];
    if (handler === undefined) {
      return apiError(
        500,
        'INTERNAL_ERROR',
        `Test: no answer planned for ${call.method} ${url.pathname}`,
      );
    }
    const reply = typeof handler === 'function' ? await handler(call) : handler;
    return reply instanceof Response ? reply.clone() : Response.json(reply);
  });
  vi.stubGlobal('fetch', fetchMock);

  return {
    calls,
    /** Calls to one endpoint, oldest first. */
    callsTo: (key: string) =>
      calls.filter((call) => `${call.method} ${call.path.split('?')[0]}` === key),
    /** Changes or adds an answer while the test runs. */
    reply(key: string, handler: Handler) {
      table[key] = handler;
    },
  };
}
