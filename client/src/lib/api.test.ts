import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch } from './api';

function stubFetch(response: Response | Error) {
  const fetchMock = vi.fn<typeof fetch>(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('apiFetch', () => {
  it('calls the same-origin /api prefix and returns the parsed JSON', async () => {
    const fetchMock = stubFetch(json(200, { status: 'ok', database: 'ok' }));
    await expect(apiFetch('/health')).resolves.toEqual({ status: 'ok', database: 'ok' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/health',
      expect.objectContaining({ method: 'GET', credentials: 'same-origin' }),
    );
  });

  it('sends a JSON body with the right header', async () => {
    const fetchMock = stubFetch(json(201, { id: 'abc' }));
    await apiFetch('/classes/join', { method: 'POST', body: { code: 'ABC123' } });
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"code":"ABC123"}');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('returns undefined for 204 No Content', async () => {
    stubFetch(new Response(null, { status: 204 }));
    await expect(apiFetch('/notifications/read', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('throws an ApiError carrying the server code, message and details', async () => {
    stubFetch(
      json(403, {
        error: {
          code: 'FORBIDDEN',
          message: 'Bạn không có quyền.',
          details: { need: 'nguoi_day' },
        },
      }),
    );
    const error = await apiFetch('/classes').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
      message: 'Bạn không có quyền.',
      details: { need: 'nguoi_day' },
    });
  });

  it('falls back to a generic Vietnamese message when the error body is not ours', async () => {
    stubFetch(new Response('<html>Bad Gateway</html>', { status: 502 }));
    const error = await apiFetch('/health').catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 502, code: 'INTERNAL_ERROR' });
    expect((error as ApiError).message).toBe('Máy chủ đang gặp sự cố. Vui lòng thử lại.');
  });

  it('reports a lost connection as NETWORK_ERROR so pages can show the offline state', async () => {
    stubFetch(new TypeError('Failed to fetch'));
    const error = await apiFetch('/health').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    expect((error as ApiError).isNetworkError).toBe(true);
  });
});
