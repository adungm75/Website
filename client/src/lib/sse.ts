import { apiErrorSchema } from '@app/shared';
import { ApiError } from './api';

/** One server-sent event, with its JSON data. */
export interface StreamEvent {
  event: string;
  data: unknown;
}

/**
 * Posts JSON and reads the answer as server-sent events, calling `onEvent` for each one as it
 * arrives. A refusal before the stream (a JSON error body) is thrown as an `ApiError`, like
 * `apiFetch` does.
 */
export async function postEvents(
  path: string,
  body: unknown,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(0, 'NETWORK_ERROR', 'Không kết nối được tới máy chủ.');
  }
  if (!response.ok || !response.body) {
    const parsed = apiErrorSchema.safeParse(await response.json().catch(() => null));
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new ApiError(response.status, code, message, details);
    }
    throw new ApiError(
      response.status,
      'INTERNAL_ERROR',
      'Máy chủ đang gặp sự cố. Vui lòng thử lại.',
    );
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  for (;;) {
    let chunk: Awaited<ReturnType<typeof reader.read>>;
    try {
      chunk = await reader.read();
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
      throw new ApiError(0, 'NETWORK_ERROR', 'Mất kết nối khi đang nhận câu trả lời.');
    }
    if (chunk.done) return;
    pending += chunk.value;
    const blocks = pending.split('\n\n');
    pending = blocks.pop() ?? '';
    for (const block of blocks) {
      const event = /^event: (.*)$/m.exec(block)?.[1] ?? 'message';
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (data === undefined) continue;
      try {
        onEvent({ event, data: JSON.parse(data) as unknown });
      } catch (error) {
        if (error instanceof SyntaxError) continue;
        throw error;
      }
    }
  }
}
