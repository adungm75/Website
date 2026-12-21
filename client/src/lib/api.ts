import { examTab } from './exam-tab';
import { apiErrorSchema } from '@app/shared';

/** A failed API call. `message` is Vietnamese and can be shown to the user as is. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** The request never reached the server: pages show their "offline" state. */
  get isNetworkError(): boolean {
    return this.code === 'NETWORK_ERROR';
  }
}

export interface ApiRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Sent as JSON. */
  body?: unknown;
  /** Sent as is, with its own content type, instead of a JSON body (an uploaded file). */
  file?: Blob;
  signal?: AbortSignal;
}

/**
 * Calls the backend on the page's own origin (`/api/...`): Vite proxies it in development
 * and Caddy in production, so the session cookie is always same-site.
 */
export async function apiFetch<T>(path: string, request: ApiRequest = {}): Promise<T> {
  const { method = 'GET', body, file, signal } = request;

  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        ...((path.startsWith('/attempts/') || path.endsWith('/start')) && {
          'X-Exam-Tab': examTab,
        }),
        ...(file
          ? { 'Content-Type': file.type || 'application/octet-stream' }
          : body === undefined
            ? undefined
            : { 'Content-Type': 'application/json' }),
      },
      body: file ?? (body === undefined ? undefined : JSON.stringify(body)),
      signal,
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(0, 'NETWORK_ERROR', 'Không kết nối được tới máy chủ.');
  }

  if (response.ok) {
    return (response.status === 204 ? undefined : await response.json()) as T;
  }

  const parsed = apiErrorSchema.safeParse(await response.json().catch(() => null));
  if (parsed.success) {
    const { code, message, details } = parsed.data.error;
    throw new ApiError(response.status, code, message, details);
  }
  // Not our error body: the reverse proxy answered, or the server is down.
  throw new ApiError(
    response.status,
    'INTERNAL_ERROR',
    'Máy chủ đang gặp sự cố. Vui lòng thử lại.',
  );
}
