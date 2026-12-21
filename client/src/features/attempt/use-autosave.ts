import { examTab } from '@/lib/exam-tab';
import type { SaveAnswersInput, SaveAnswersResult } from '@app/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch } from '@/lib/api';
import type { AnswerOutbox } from './answer-outbox';

/** How often pending answers go to the server (section 8.6). */
export const SAVE_INTERVAL_MS = 10_000;
/** A send that hangs (a half-dead connection) is given up after this, and tried again later. */
export const SAVE_TIMEOUT_MS = 8_000;

export type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: string }
  /** Refused for another reason than the network; the message says what to do. */
  | { kind: 'error'; message: string }
  /** The attempt is over on the server: nothing more is taken. */
  | { kind: 'closed' };

/** The question ids of a batch that a 400 points at (`answers.<n>.…`). */
function refusedIds(error: ApiError, batch: SaveAnswersInput): string[] {
  if (!Array.isArray(error.details)) return [];
  return (error.details as { path?: unknown }[]).flatMap((detail) => {
    const index =
      typeof detail.path === 'string' ? /^answers\.(\d+)\./.exec(detail.path)?.[1] : undefined;
    const answer = index === undefined ? undefined : batch.answers[Number(index)];
    return answer ? [answer.questionId] : [];
  });
}

/**
 * Sends the outbox every 10 seconds, whenever asked (a change of question) and once the
 * network is back; a request asked for while one is on its way follows right after it. While
 * the network is down answers stay on the device and the page says so.
 */
export function useAutosave(attemptId: string, outbox: AnswerOutbox) {
  const [state, setState] = useState<SaveState>({ kind: 'idle' });
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const sending = useRef(false);
  const again = useRef(false);
  const closed = useRef(false);

  const flush = useCallback(async (): Promise<void> => {
    if (closed.current) return;
    if (sending.current) {
      again.current = true;
      return;
    }
    sending.current = true;
    try {
      // One send, then another if something was asked for meanwhile.
      do {
        again.current = false;
        await sendOnce();
      } while (again.current && !closed.current);
    } finally {
      sending.current = false;
    }

    async function sendOnce(): Promise<void> {
      const batch: SaveAnswersInput | undefined = outbox.batch();
      if (!batch) return;
      setState({ kind: 'saving' });
      // A timeout, not an abort: it reads as a lost network (`apiFetch` → NETWORK_ERROR).
      const controller = new AbortController();
      const timer = window.setTimeout(
        () => controller.abort(new DOMException('Hết thời gian chờ', 'TimeoutError')),
        SAVE_TIMEOUT_MS,
      );
      try {
        const result = await apiFetch<SaveAnswersResult>(`/attempts/${attemptId}/answers`, {
          method: 'PUT',
          body: batch,
          signal: controller.signal,
        });
        outbox.confirm(batch);
        setOffline(false);
        setState({ kind: 'saved', at: result.savedAt });
      } catch (error) {
        if (!(error instanceof ApiError) || error.isNetworkError) {
          setOffline(true);
          setState({ kind: 'idle' });
        } else if (error.code === 'ATTEMPT_CLOSED') {
          closed.current = true;
          // Nothing more will be taken: no copy of the answers stays on a shared computer.
          outbox.clear();
          setState({ kind: 'closed' });
        } else if (error.status === 400) {
          // An answer the server can never take must not hold back the others.
          outbox.drop(refusedIds(error, batch));
          again.current = true;
          setState({ kind: 'idle' });
        } else {
          setState({
            kind: 'error',
            message:
              error.status === 401
                ? 'Phiên đăng nhập đã hết. Hãy đăng nhập lại ở thẻ khác rồi quay lại; đáp án vẫn được giữ trên máy.'
                : error.message,
          });
        }
      } finally {
        window.clearTimeout(timer);
      }
    }
  }, [attemptId, outbox]);

  useEffect(() => {
    const timer = window.setInterval(() => void flush(), SAVE_INTERVAL_MS);
    const online = () => {
      setOffline(false);
      void flush();
    };
    const lost = () => setOffline(true);
    // Leaving the page: one last try that outlives it.
    const leaving = () => {
      const batch = outbox.batch();
      if (!batch || closed.current) return;
      void fetch(`/api/attempts/${attemptId}/answers`, {
        method: 'PUT',
        keepalive: true,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Exam-Tab': examTab },
        body: JSON.stringify(batch),
      }).catch(() => undefined);
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', lost);
    window.addEventListener('pagehide', leaving);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', lost);
      window.removeEventListener('pagehide', leaving);
    };
  }, [flush, attemptId, outbox]);

  return { state, offline, flush };
}
