import {
  MAX_AI_QUESTIONS,
  type AiMessage,
  type AiSessionDetail,
  type AiSessionSummary,
  type AiUsage,
  type GeneratedDraft,
  type GenerateQuestionsInput,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, History as HistoryIcon, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { apiFetch, ApiError } from '@/lib/api';
import { postEvents } from '@/lib/sse';
import { usePageTitle } from '@/lib/use-page-title';
import { Composer } from './Composer';
import { Conversation } from './Conversation';
import { DraftPanel } from './DraftPanel';
import { GenerateForm } from './GenerateForm';
import { History } from './History';
import { EMPTY_REQUEST, type Request } from './request';

const lastDraftOf = (messages: AiMessage[]) =>
  messages.findLast((message) => message.draftId)?.draftId ?? null;

/** "Soạn 10 câu: kiểm thử phần mềm": the topic a draft was asked with, for "Tạo lại câu này". */
function topicOf(messages: AiMessage[], draftId: string): string {
  for (const [index, message] of messages.entries()) {
    if (message.role !== 'user' || messages[index + 1]?.draftId !== draftId) continue;
    const topic = /^Soạn \d+ câu: (.*)$/.exec(message.content)?.[1];
    if (topic) return topic;
  }
  return '';
}

/** G5 (US-47): a chat with the assistant; the question set it writes opens beside it. */
export function AssistantPage() {
  usePageTitle('Trợ lý AI');
  const queryClient = useQueryClient();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [request, setRequest] = useState<Request>(EMPTY_REQUEST);
  const [formError, setFormError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** The draft shown beside the chat (in its place on narrow screens). */
  const [draftId, setDraftId] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);

  const usage = useQuery<AiUsage, ApiError>({
    queryKey: ['ai-usage'],
    queryFn: ({ signal }) => apiFetch<AiUsage>('/ai/usage', { signal }),
  });
  const sessions = useQuery<AiSessionSummary[], ApiError>({
    queryKey: ['ai-sessions'],
    queryFn: ({ signal }) => apiFetch<AiSessionSummary[]>('/ai/sessions', { signal }),
  });
  const setUsage = (next: AiUsage) => queryClient.setQueryData(['ai-usage'], next);
  const refreshUsage = () => void queryClient.invalidateQueries({ queryKey: ['ai-usage'] });
  const refreshSessions = () => void queryClient.invalidateQueries({ queryKey: ['ai-sessions'] });

  async function openSession(id: string | null) {
    setHistoryOpen(false);
    setError(null);
    if (id === null) {
      setSessionId(null);
      setMessages([]);
      setDraftId(null);
      return;
    }
    setOpening(true);
    try {
      const detail = await apiFetch<AiSessionDetail>(`/ai/sessions/${id}`);
      setSessionId(detail.id);
      setMessages(detail.messages);
      setDraftId(null);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Không mở được cuộc trò chuyện.');
    } finally {
      setOpening(false);
    }
  }

  async function send() {
    const message = text.trim();
    if (!message || busy) return;
    setError(null);
    const at = new Date().toISOString();
    // What has come so far stays on screen however the answer ends, as it does on the server.
    let answer = '';
    setMessages((list) => [...list, { role: 'user', content: message, at, kind: 'chat' }]);
    setText('');
    setStreaming('');
    const controller = new AbortController();
    stop.current = controller;
    try {
      let id = sessionId;
      if (!id) {
        id = (await apiFetch<AiSessionDetail>('/ai/sessions', { method: 'POST' })).id;
        setSessionId(id);
      }
      let failure: string | null = null;
      await postEvents(
        `/ai/sessions/${id}/chat`,
        { message },
        ({ event, data }) => {
          if (event === 'delta') {
            answer += (data as { text: string }).text;
            setStreaming(answer);
          } else if (event === 'done') {
            setUsage((data as { usage: AiUsage }).usage);
          } else if (event === 'error') {
            failure = (data as { message: string }).message;
          }
        },
        controller.signal,
      );
      if (failure) {
        setError(failure);
        // The turn was counted even though the answer broke off.
        refreshUsage();
      }
    } catch (reason) {
      refreshUsage();
      if (!(reason instanceof DOMException && reason.name === 'AbortError')) {
        setError(reason instanceof ApiError ? reason.message : 'Không gửi được câu hỏi.');
        // Nothing came back: the question returns to the box, ready to be sent again.
        if (!answer) {
          setMessages((list) => list.slice(0, -1));
          setText(message);
        }
      }
    } finally {
      if (answer) {
        setMessages((list) => [...list, { role: 'assistant', content: answer, at, kind: 'chat' }]);
      }
      setStreaming(null);
      refreshSessions();
    }
  }

  const generate = useMutation<GeneratedDraft, ApiError, GenerateQuestionsInput>({
    mutationFn: (body) => apiFetch<GeneratedDraft>('/ai/generate', { method: 'POST', body }),
    onMutate: (body) => {
      setError(null);
      setFormOpen(false);
      setMessages((list) => [
        ...list,
        {
          role: 'user',
          content: `Soạn ${body.count} câu: ${body.topic}`,
          at: new Date().toISOString(),
          kind: 'generate',
        },
      ]);
    },
    onSuccess: (result) => {
      queryClient.setQueryData(['draft', result.draft.id], result.draft);
      setUsage(result.usage);
      setSessionId(result.sessionId);
      setDraftId(result.draft.id);
      setMessages((list) => [
        ...list,
        {
          role: 'assistant',
          content: `Đã soạn ${result.draft.questions.length} câu vào bản nháp. Bạn xem lại, sửa từng câu rồi bấm "Tạo đề".`,
          at: new Date().toISOString(),
          kind: 'generate',
          draftId: result.draft.id,
        },
      ]);
      refreshSessions();
    },
    onError: (reason) => {
      // The request stays in the form, ready to be sent again.
      setMessages((list) => list.slice(0, -1));
      setError(reason.message);
      refreshUsage();
    },
  });
  const busy = streaming !== null || generate.isPending || opening;

  function onGenerate() {
    setFormError(null);
    const topic = request.topic.trim();
    if (!request.subjectId) return setFormError('Vui lòng chọn môn học.');
    if (!topic) return setFormError('Vui lòng nhập chủ đề.');
    if (request.kinds.length === 0) return setFormError('Chọn ít nhất một loại câu.');
    if (!(request.count >= 1 && request.count <= MAX_AI_QUESTIONS)) {
      return setFormError(`Số câu từ 1 tới ${MAX_AI_QUESTIONS}.`);
    }
    generate.mutate({
      subjectId: request.subjectId,
      topic,
      count: request.count,
      kinds: request.kinds,
      ...(request.difficulty && { difficulty: request.difficulty }),
      ...(request.material.trim() && { material: request.material }),
      ...(sessionId && { sessionId }),
    });
  }

  const empty = messages.length === 0 && !busy;
  const latestDraft = lastDraftOf(messages);
  const history = (
    <History
      sessions={sessions}
      current={sessionId}
      disabled={busy}
      onOpen={(id) => void openSession(id)}
    />
  );
  const errorAlert = error && <Alert tone="danger">{error}</Alert>;

  return (
    <div data-full-page className="flex h-[calc(100dvh-3.5rem)] min-h-96 bg-surface">
      <aside
        className={`hidden w-64 shrink-0 flex-col border-r border-border bg-background ${draftId ? '' : 'lg:flex'}`}
      >
        {history}
      </aside>

      <section
        aria-label="Trò chuyện"
        className={`min-w-0 flex-1 flex-col ${draftId ? 'hidden lg:flex' : 'flex'}`}
      >
        <div className="flex h-14 shrink-0 items-center gap-1 px-2 sm:px-4">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Mở lịch sử trò chuyện"
            onClick={() => setHistoryOpen(true)}
            className={draftId ? '' : 'lg:hidden'}
          >
            <HistoryIcon aria-hidden="true" className="size-5" />
          </Button>
          <h1 className="px-2 text-base font-semibold">Trợ lý AI</h1>
          {latestDraft && !draftId && (
            <Button variant="ghost" className="ml-auto" onClick={() => setDraftId(latestDraft)}>
              <FileText aria-hidden="true" />
              Bản nháp
            </Button>
          )}
        </div>

        {empty ? (
          <div className="flex min-h-0 flex-1 flex-col justify-end gap-4 px-4 pb-8 sm:flex-none sm:pt-[18vh]">
            <p className="text-center text-2xl font-semibold sm:text-3xl">
              Tôi có thể giúp gì cho bạn?
            </p>
            {errorAlert && <div className="mx-auto w-full max-w-3xl">{errorAlert}</div>}
          </div>
        ) : (
          <Conversation
            messages={messages}
            streaming={streaming}
            working={generate.isPending ? 'Trợ lý đang soạn bộ đề…' : null}
            onOpenDraft={setDraftId}
          >
            {errorAlert}
          </Conversation>
        )}

        <div className="mx-auto w-full max-w-3xl shrink-0 px-3 pb-3 sm:px-4">
          <Composer
            text={text}
            onText={setText}
            onSend={() => void send()}
            onStop={streaming !== null ? () => stop.current?.abort() : undefined}
            onCompose={() => setFormOpen(true)}
            busy={busy}
          />
          <div className="mt-2 flex flex-col gap-0.5 text-center text-xs text-subtle">
            {usage.data ? (
              <p>
                Đã dùng {usage.data.used}/{usage.data.limit} lượt hôm nay
                {usage.data.provider === 'mock' &&
                  ' · Chế độ thử: trợ lý trả lời bằng nội dung mẫu'}
              </p>
            ) : (
              usage.isError && <p>Không tải được hạn mức AI.</p>
            )}
            <p>
              Nội dung bạn gửi sẽ rời máy chủ của trường để tới nhà cung cấp AI. Đừng dán tên, mã
              hay bài làm của người học.
            </p>
          </div>
        </div>
      </section>

      {draftId && (
        <section
          aria-labelledby="assistant-draft"
          className="flex min-w-0 flex-1 flex-col border-border bg-background lg:border-l"
        >
          <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-4">
            <h2 id="assistant-draft" className="text-base font-semibold">
              Bản nháp bộ đề
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Đóng bản nháp"
              onClick={() => setDraftId(null)}
            >
              <X aria-hidden="true" className="size-5" />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <DraftPanel
              key={draftId}
              draftId={draftId}
              topic={topicOf(messages, draftId)}
              sessionId={sessionId}
              onUsage={setUsage}
            />
          </div>
        </section>
      )}

      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="left" className="w-72 gap-0">
          <SheetHeader>
            <SheetTitle>Lịch sử trò chuyện</SheetTitle>
            <SheetDescription className="sr-only">Chọn một cuộc trò chuyện cũ</SheetDescription>
          </SheetHeader>
          {history}
        </SheetContent>
      </Sheet>

      <Sheet open={formOpen} onOpenChange={setFormOpen}>
        <SheetContent className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
          <SheetHeader>
            <SheetTitle className="text-base">Soạn bộ đề</SheetTitle>
            <SheetDescription>
              Trợ lý viết câu hỏi vào bản nháp để bạn duyệt trước khi tạo đề.
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 pt-0">
            <GenerateForm
              request={request}
              onChange={setRequest}
              onSubmit={onGenerate}
              pending={busy}
              error={formError}
            />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
