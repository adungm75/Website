import { publicConfigSchema } from '@app/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestContext } from '../../test/context';
import { APP_ORIGIN, browser, signUpVerified, TEST_PASSWORD, type Browser } from '../../test/http';
import { createApp } from '../app';

const TENANT = '11111111-2222-3333-4444-555555555555';
const OTHER_TENANT = '99999999-8888-7777-6666-555555555555';

const ctx = createTestContext({
  GOOGLE_CLIENT_ID: 'google-client-id',
  GOOGLE_CLIENT_SECRET: 'google-client-secret',
  MICROSOFT_CLIENT_ID: 'microsoft-client-id',
  MICROSOFT_CLIENT_SECRET: 'microsoft-client-secret',
  MICROSOFT_TENANT_ID: TENANT,
});
const app = createApp(ctx.container);

beforeEach(() => ctx.reset());
afterEach(() => vi.unstubAllGlobals());
afterAll(() => ctx.close());

const base64Url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** An ID token as the provider's token endpoint would return it (the signature is not read). */
const idToken = (claims: Record<string, unknown>) =>
  `${base64Url({ alg: 'RS256', typ: 'JWT' })}.${base64Url(claims)}.signature`;

const TOKEN_ENDPOINTS = {
  google: 'https://oauth2.googleapis.com/token',
  microsoft: `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`,
};
type Provider = keyof typeof TOKEN_ENDPOINTS;

/** Plays the provider: the token endpoint answers with an ID token carrying `claims`. */
function stubProvider(provider: Provider, claims: Record<string, unknown>) {
  const outbound = vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== TOKEN_ENDPOINTS[provider]) throw new Error(`Unexpected request to ${url}`);
    return Response.json({
      access_token: 'access-token',
      token_type: 'Bearer',
      expires_in: 3600,
      id_token: idToken(claims),
    });
  });
  vi.stubGlobal('fetch', outbound);
  return outbound;
}

/** Starts a sign-in (or a link) and returns the URL the browser is sent to. */
async function start(client: Browser, provider: Provider, path = '/api/auth/sign-in/social') {
  const res = await client.post(path).send({ provider, callbackURL: '/lich-thi' }).expect(200);
  return new URL(res.body.url as string);
}

/** The provider sends the browser back with an authorisation code. */
function comeBack(client: Browser, provider: Provider, state: string | null) {
  return client.get(`/api/auth/callback/${provider}`).query({ code: 'authorisation-code', state });
}

async function signInWith(client: Browser, provider: Provider, claims: Record<string, unknown>) {
  stubProvider(provider, claims);
  const url = await start(client, provider);
  return comeBack(client, provider, url.searchParams.get('state'));
}

const locationOf = (res: { headers: Record<string, string> }) =>
  new URL(res.headers.location!, APP_ORIGIN);

const AN_GOOGLE = {
  sub: 'google-sub-an',
  email: 'an@example.com',
  email_verified: true,
  name: 'Nguyễn Văn An',
};

describe('US-07 · what is asked of Google and Microsoft', () => {
  it('sends Google a state, a PKCE challenge and only the scopes openid, email, profile', async () => {
    const url = await start(browser(app), 'google');

    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe('google-client-id');
    expect(url.searchParams.get('state')).toBeTruthy();
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('scope')!.split(' ').sort()).toEqual([
      'email',
      'openid',
      'profile',
    ]);
    expect(url.searchParams.get('redirect_uri')).toBe(`${APP_ORIGIN}/api/auth/callback/google`);
  });

  it('sends Microsoft to the tenant of the school with the same minimal scopes', async () => {
    const url = await start(browser(app), 'microsoft');

    expect(url.origin + url.pathname).toBe(
      `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/authorize`,
    );
    expect(url.searchParams.get('state')).toBeTruthy();
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('scope')!.split(' ').sort()).toEqual([
      'email',
      'openid',
      'profile',
    ]);
  });

  it('refuses a callback whose state it did not issue', async () => {
    const client = browser(app);
    const outbound = stubProvider('google', AN_GOOGLE);
    await start(client, 'google');

    const res = await comeBack(client, 'google', 'forged-state');

    expect(res.status).toBe(302);
    expect(locationOf(res).searchParams.get('error')).toBeTruthy();
    expect(outbound).not.toHaveBeenCalled();
    expect(await ctx.prisma.user.count()).toBe(0);
  });
});

describe('US-07 · sign in with Google', () => {
  it('creates a learner account on first sign-in and opens a session', async () => {
    const client = browser(app);
    const res = await signInWith(client, 'google', AN_GOOGLE);

    expect(res.status).toBe(302);
    expect(locationOf(res).pathname).toBe('/lich-thi');
    const me = (await client.get('/api/me').expect(200)).body;
    expect(me).toMatchObject({
      name: 'Nguyễn Văn An',
      email: 'an@example.com',
      emailVerified: true,
      role: 'nguoi_hoc',
      hasPassword: false,
      linkedProviders: ['google'],
    });
  });

  it('attaches Google to the existing account with the same verified address', async () => {
    await signUpVerified(app, ctx, { email: 'an@example.com' });

    const client = browser(app);
    const res = await signInWith(client, 'google', AN_GOOGLE);

    expect(locationOf(res).pathname).toBe('/lich-thi');
    expect(await ctx.prisma.user.count()).toBe(1);
    const me = (await client.get('/api/me').expect(200)).body;
    expect(me).toMatchObject({ hasPassword: true, linkedProviders: ['google'] });
    // Both ways lead to the same account.
    await browser(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'an@example.com', password: TEST_PASSWORD })
      .expect(200);
  });

  it('does not attach Google to an account whose address was never verified', async () => {
    await browser(app)
      .post('/api/auth/sign-up/email')
      .send({ name: 'Người lạ', email: 'an@example.com', password: TEST_PASSWORD })
      .expect(200);

    const client = browser(app);
    const res = await signInWith(client, 'google', AN_GOOGLE);

    expect(res.status).toBe(302);
    expect(locationOf(res).pathname).toBe('/dang-nhap');
    expect(locationOf(res).searchParams.get('error')).toBeTruthy();
    expect(await ctx.prisma.account.count({ where: { providerId: 'google' } })).toBe(0);
    await client.get('/api/me').expect(401);
  });

  it('US-10 · links Google from the account page for the next sign-in', async () => {
    const client = await signUpVerified(app, ctx, { email: 'binh@example.com' });
    const binhGoogle = {
      sub: 'google-sub-binh',
      email: 'binh@example.com',
      email_verified: true,
      name: 'Trần Thị Bình',
    };
    stubProvider('google', binhGoogle);

    const url = await start(client, 'google', '/api/auth/link-social');
    await comeBack(client, 'google', url.searchParams.get('state')).expect(302);

    expect((await client.get('/api/me').expect(200)).body.linkedProviders).toEqual(['google']);
    const nextTime = browser(app);
    await signInWith(nextTime, 'google', binhGoogle);
    expect((await nextTime.get('/api/me').expect(200)).body.email).toBe('binh@example.com');
    expect(await ctx.prisma.user.count()).toBe(1);
  });
});

describe('US-07 · sign in with the Microsoft account of the school', () => {
  const lanMicrosoft = (tid: string) => ({
    oid: 'entra-object-id-lan',
    tid,
    email: 'lan@truong.edu.vn',
    name: 'Lê Thị Lan',
  });

  it('accepts an account of the configured tenant', async () => {
    const client = browser(app);
    const res = await signInWith(client, 'microsoft', lanMicrosoft(TENANT));

    expect(locationOf(res).pathname).toBe('/lich-thi');
    const me = (await client.get('/api/me').expect(200)).body;
    expect(me).toMatchObject({ email: 'lan@truong.edu.vn', linkedProviders: ['microsoft'] });
  });

  it('refuses a token that belongs to another tenant', async () => {
    const client = browser(app);
    const res = await signInWith(client, 'microsoft', lanMicrosoft(OTHER_TENANT));

    expect(res.status).toBe(302);
    expect(locationOf(res).pathname).toBe('/dang-nhap');
    expect(locationOf(res).searchParams.get('error')).toBe('tenant_not_allowed');
    expect(await ctx.prisma.user.count()).toBe(0);
    await client.get('/api/me').expect(401);
  });

  it('attaches Microsoft to the existing account with the same verified address', async () => {
    await signUpVerified(app, ctx, { email: 'lan@truong.edu.vn' });
    await signInWith(browser(app), 'microsoft', lanMicrosoft(TENANT));

    expect(await ctx.prisma.user.count()).toBe(1);
    expect(await ctx.prisma.account.count()).toBe(2);
  });
});

describe('US-07 / US-11 · sign-in methods offered by GET /api/config', () => {
  const methodsOf = async (target: typeof app) =>
    publicConfigSchema.parse((await browser(target).get('/api/config').expect(200)).body)
      .signInMethods;

  it('offers only e-mail and phone when no provider keys are configured', async () => {
    const bare = createTestContext();
    try {
      const bareApp = createApp(bare.container);
      expect(await methodsOf(bareApp)).toEqual(['email', 'phone']);
      const res = await browser(bareApp)
        .post('/api/auth/sign-in/social')
        .send({ provider: 'google', callbackURL: '/lich-thi' });
      expect(res.status).toBe(404);
      expect(res.body.error).toEqual({
        code: 'PROVIDER_NOT_FOUND',
        message: 'Cách đăng nhập này chưa được bật.',
      });
    } finally {
      await bare.close();
    }
  });

  it('puts the Microsoft account of the school first at a university', async () => {
    await ctx.prisma.schoolConfig.create({
      data: { schoolName: 'Trường Đại học Bách khoa', schoolType: 'dai_hoc' },
    });
    expect(await methodsOf(app)).toEqual(['microsoft', 'google', 'email', 'phone']);
  });

  it('puts Google first and hides Microsoft at a high school', async () => {
    await ctx.prisma.schoolConfig.create({
      data: { schoolName: 'Trường THPT Mẫu', schoolType: 'pho_thong' },
    });
    expect(await methodsOf(app)).toEqual(['google', 'email', 'phone']);
  });
});
