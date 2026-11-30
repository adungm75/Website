import {
  MAX_AI_QUESTIONS,
  SHEET_KINDS,
  type AiMessage,
  type AiSessionDetail,
  type AiSessionSummary,
  type AiUsage,
  type DraftDetail,
  type GeneratedDraft,
  type GenerateQuestionsInput,
  type SheetKind,
  type Subject,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { TextLink } from '@/components/ui/text-link';
import { DraftEditor } from '@/features/imports/DraftPage';
import { apiFetch, ApiError } from '@/lib/api';
import { postEvents } from '@/lib/sse';
import { usePageTitle } from '@/lib/use-page-title';

const KIND_NAMES: Record<SheetKind, string> = {
  mot_dap_an: 'Một đáp án',
  nhieu_dap_an: 'Nhiều đáp án',
  keo_tha_dien: 'Kéo thả – điền chỗ trống',
  keo_tha_sap_xep: 'Kéo thả – sắp xếp',
  noi_cap: 'Nối cặp',
};

interface Request {
  subjectId: string;
  topic: string;
  count: number;
  kinds: SheetKind[];
  difficulty: '' | 'de' | 'trung_binh' | 'kho';
  material: string;
}

/** Ready-made requests (section 10.9). */
const TEMPLATES: { label: string; request: Omit<Request, 'subjectId' | 'material'> }[] = [
  {
    label: 'Soạn 10 câu một đáp án về kiểm thử phần mềm, mức trung bình',
    request: {
      topic: 'kiểm thử phần mềm',
      count: 10,
      kinds: ['mot_dap_an'],
      difficulty: 'trung_binh',
    },
  },
  {
    label: 'Soạn 5 câu nhiều đáp án về quy trình Scrum, mức khó',
    request: { topic: 'quy trình Scrum', count: 5, kinds: ['nhieu_dap_an'], difficulty: 'kho' },
  },
  {
    label: 'Soạn 6 câu đủ các loại về UML, mức dễ',
    request: { topic: 'biểu đồ UML', count: 6, kinds: [...SHEET_KINDS], difficulty: 'de' },
  },
];

const EMPTY_REQUEST: Request = {
  subjectId: '',
  topic: '',
  count: 10,
  kinds: ['mot_dap_an'],
  difficulty: '',
  material: '',
};

const selectClass = 'h-11 rounded-md border border-border-strong bg-surface px-3 text-base';

/** "Đã dùng 12/50 lượt hôm nay", and what leaves the server. */
function UsageLine({ usage }: { usage?: AiUsage }) {
  return (
    <div className="flex flex-col gap-1 text-[13px]">
      {usage && (
        <p className="font-medium">
          Đã dùng {usage.used}/{usage.limit} lượt hôm nay
          {usage.provider === 'mock' && ' · Chế độ thử: trợ lý trả lời bằng nội dung mẫu'}
        </p>
      )}
      <p className="text-muted-foreground">
        Nội dung bạn gửi sẽ rời máy chủ của trường để tới nhà cung cấp AI. Đừng dán tên, mã hay bài
        làm của người học.
      </p>
    </div>
  );
}

/** The conversation, the newest message at the bottom. */
function Messages({ messages, streaming }: { messages: AiMessage[]; streaming: string | null }) {
  if (messages.length === 0 && streaming === null) {
    return (
      <p className="text-sm text-muted-foreground">
        Hỏi trợ lý về lý thuyết, nhờ gợi ý câu hỏi, hoặc dùng mục "Soạn bộ đề" bên dưới.
      </p>
    );
  }
  return (
    <ol role="log" aria-label="Tin nhắn" className="flex max-h-[50vh] flex-col gap-2 overflow-auto">
      {messages.map((message, index) => (
        <li
          key={index}
          className={`max-w-full whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm ${
            message.role === 'user'
              ? 'self-end bg-primary-soft'
              : 'self-start border border-border bg-surface'
          }`}
        >
          <span className="sr-only">{message.role === 'user' ? 'Bạn: ' : 'Trợ lý: '}</span>
          {message.content}
        </li>
      ))}
      {streaming !== null && (
        <li className="self-start max-w-full whitespace-pre-wrap break-words rounded-lg border border-border bg-surface px-3 py-2 text-sm">
          <span className="sr-only">Trợ lý: </span>
          {streaming || 'Trợ lý đang trả lời…'}
        </li>
      )}
    </ol>
  );
}

function GenerateForm({
  request,
  onChange,
  onSubmit,
  pending,
  error,
}: {
  request: Request;
  onChange: (request: Request) => void;
  onSubmit: () => void;
  pending: boolean;
  error: string | null;
}) {
  const id = useId();
  const subjects = useQuery<Subject[], ApiError>({
    queryKey: ['subjects'],
    queryFn: ({ signal }) => apiFetch<Subject[]>('/subjects', { signal }),
  });
  const set = (change: Partial<Request>) => onChange({ ...request, ...change });
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }
  return (
    <form aria-label="Soạn bộ đề" onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {TEMPLATES.map((template) => (
          <Button
            key={template.label}
            type="button"
            variant="outline"
            className="h-auto min-h-11 max-w-full shrink justify-start whitespace-normal text-left"
            onClick={() => set(template.request)}
          >
            {template.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-subject`} className="font-medium">
          Môn học
        </label>
        <select
          id={`${id}-subject`}
          value={request.subjectId}
          onChange={(event) => set({ subjectId: event.target.value })}
          disabled={!subjects.isSuccess}
          className={selectClass}
        >
          <option value="">
            {subjects.isPending
              ? 'Đang tải môn học…'
              : subjects.isError
                ? 'Không tải được môn học'
                : 'Chọn môn học'}
          </option>
          {subjects.data?.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.code} · {subject.name}
            </option>
          ))}
        </select>
      </div>
      <TextField
        label="Chủ đề"
        value={request.topic}
        onChange={(event) => set({ topic: event.target.value })}
        maxLength={500}
        placeholder="Kiểm thử phần mềm"
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Số câu"
          type="number"
          min={1}
          max={MAX_AI_QUESTIONS}
          value={Number.isNaN(request.count) ? '' : request.count}
          onChange={(event) => set({ count: event.target.valueAsNumber })}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-difficulty`} className="font-medium">
            Độ khó
          </label>
          <select
            id={`${id}-difficulty`}
            value={request.difficulty}
            onChange={(event) => set({ difficulty: event.target.value as Request['difficulty'] })}
            className={selectClass}
          >
            <option value="">Trộn các mức</option>
            <option value="de">Dễ</option>
            <option value="trung_binh">Trung bình</option>
            <option value="kho">Khó</option>
          </select>
        </div>
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-medium">Loại câu</legend>
        {SHEET_KINDS.map((kind) => (
          <label key={kind} className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={request.kinds.includes(kind)}
              onChange={(event) =>
                set({
                  kinds: event.target.checked
                    ? [...request.kinds, kind]
                    : request.kinds.filter((item) => item !== kind),
                })
              }
              className="size-5 accent-primary"
            />
            {KIND_NAMES[kind]}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-material`} className="font-medium">
          Tài liệu (không bắt buộc)
        </label>
        <textarea
          id={`${id}-material`}
          value={request.material}
          onChange={(event) => set({ material: event.target.value })}
          rows={4}
          placeholder="Dán đoạn giáo trình để trợ lý chỉ soạn câu hỏi từ nội dung này."
          className="rounded-md border border-border-strong bg-surface p-3 text-sm"
        />
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Trợ lý đang soạn…' : 'Soạn bộ đề'}
        </Button>
      </div>
    </form>
  );
}

/** The draft the assistant wrote, with "Tạo lại câu này" on each card (US-47). */
function DraftPanel({
  draftId,
  topic,
  sessionId,
  onUsage,
}: {
  draftId: string;
  topic: string;
  sessionId: string | null;
  onUsage: (usage: AiUsage) => void;
}) {
  const queryClient = useQueryClient();
  const draft = useQuery<DraftDetail, ApiError>({
    queryKey: ['draft', draftId],
    queryFn: ({ signal }) => apiFetch<DraftDetail>(`/drafts/${draftId}`, { signal }),
  });
  const regenerate = useMutation<GeneratedDraft, ApiError, number>({
    mutationFn: (index) =>
      apiFetch<GeneratedDraft>(`/ai/drafts/${draftId}/regenerate`, {
        method: 'POST',
        body: { index, ...(topic && { topic }), ...(sessionId && { sessionId }) },
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(['draft', draftId], result.draft);
      onUsage(result.usage);
    },
  });
  if (draft.isPending) return <ListSkeleton rows={4} />;
  // A failed refresh keeps showing the draft already there.
  if (!draft.data) return <LoadError what="bản nháp" query={draft} />;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-muted-foreground">
        Mọi thay đổi trên thẻ được lưu ngay vào bản nháp.{' '}
        <TextLink to={`/gv/nhap-de/${draftId}`}>Mở bản nháp ở trang Nhập đề</TextLink>
      </p>
      {regenerate.isError && <Alert tone="danger">{regenerate.error.message}</Alert>}
      <DraftEditor
        draft={draft.data}
        onRegenerate={(index) => regenerate.mutate(index)}
        regenerating={regenerate.isPending ? (regenerate.variables ?? null) : null}
        busy={regenerate.isPending}
      />
    </div>
  );
}

/** G5 (US-47): conversation on the left, the draft question set on the right. */
export function AssistantPage() {
  usePageTitle('Trợ lý AI');
  const queryClient = useQueryClient();
  const chatId = useId();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [request, setRequest] = useState<Request>(EMPTY_REQUEST);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [topic, setTopic] = useState('');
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
  const refreshSessions = () => void queryClient.invalidateQueries({ queryKey: ['ai-sessions'] });

  async function openSession(id: string) {
    setChatError(null);
    if (!id) {
      setSessionId(null);
      setMessages([]);
      setDraftId(null);
      setTopic('');
      return;
    }
    try {
      const detail = await apiFetch<AiSessionDetail>(`/ai/sessions/${id}`);
      setSessionId(detail.id);
      setMessages(detail.messages);
      setDraftId(detail.messages.findLast((message) => message.draftId)?.draftId ?? null);
      // "Soạn 10 câu: kiểm thử phần mềm": the topic of the last set, for "Tạo lại câu này".
      const asked = detail.messages.findLast(
        (message) => message.role === 'user' && message.kind === 'generate',
      );
      setTopic(/^Soạn \d+ câu: (.*)$/.exec(asked?.content ?? '')?.[1] ?? '');
    } catch (error) {
      setChatError(error instanceof ApiError ? error.message : 'Không mở được cuộc trò chuyện.');
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const message = text.trim();
    if (!message || streaming !== null) return;
    setChatError(null);
    const at = new Date().toISOString();
    // What has come so far stays on screen however the answer ends, as it does on the server.
    let answer = '';
    let started = false;
    try {
      let id = sessionId;
      if (!id) {
        id = (await apiFetch<AiSessionDetail>('/ai/sessions', { method: 'POST' })).id;
        setSessionId(id);
      }
      setMessages((list) => [...list, { role: 'user', content: message, at, kind: 'chat' }]);
      setText('');
      setStreaming('');
      started = true;
      stop.current = new AbortController();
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
        stop.current.signal,
      );
      if (failure) {
        setChatError(failure);
        // The turn was counted even though the answer broke off.
        void queryClient.invalidateQueries({ queryKey: ['ai-usage'] });
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setChatError(error instanceof ApiError ? error.message : 'Không gửi được câu hỏi.');
        void queryClient.invalidateQueries({ queryKey: ['ai-usage'] });
      }
    } finally {
      if (started && answer) {
        setMessages((list) => [...list, { role: 'assistant', content: answer, at, kind: 'chat' }]);
      }
      setStreaming(null);
      refreshSessions();
    }
  }

  const generate = useMutation<GeneratedDraft, ApiError, GenerateQuestionsInput>({
    mutationFn: (body) => apiFetch<GeneratedDraft>('/ai/generate', { method: 'POST', body }),
    onSuccess: (result, body) => {
      queryClient.setQueryData(['draft', result.draft.id], result.draft);
      setUsage(result.usage);
      setSessionId(result.sessionId);
      setDraftId(result.draft.id);
      setTopic(body.topic);
      const at = new Date().toISOString();
      setMessages((list) => [
        ...list,
        { role: 'user', content: `Soạn ${body.count} câu: ${body.topic}`, at, kind: 'generate' },
        {
          role: 'assistant',
          content: `Đã soạn ${result.draft.questions.length} câu vào bản nháp bên phải.`,
          at,
          kind: 'generate',
          draftId: result.draft.id,
        },
      ]);
      refreshSessions();
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: ['ai-usage'] }),
  });
  const [formError, setFormError] = useState<string | null>(null);
  function onGenerate() {
    setFormError(null);
    if (!request.subjectId) return setFormError('Vui lòng chọn môn học.');
    if (!request.topic.trim()) return setFormError('Vui lòng nhập chủ đề.');
    if (request.kinds.length === 0) return setFormError('Chọn ít nhất một loại câu.');
    if (!(request.count >= 1 && request.count <= MAX_AI_QUESTIONS)) {
      return setFormError(`Số câu từ 1 tới ${MAX_AI_QUESTIONS}.`);
    }
    generate.mutate({
      subjectId: request.subjectId,
      topic: request.topic,
      count: request.count,
      kinds: request.kinds,
      ...(request.difficulty && { difficulty: request.difficulty }),
      ...(request.material.trim() && { material: request.material }),
      ...(sessionId && { sessionId }),
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Trợ lý AI</h1>
      {usage.isError ? (
        <LoadError what="hạn mức AI" query={usage} />
      ) : (
        <UsageLine usage={usage.data} />
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby={`${chatId}-chat`} className="flex min-w-0 flex-col gap-3">
          <h2 id={`${chatId}-chat`} className="text-lg font-semibold">
            Trò chuyện
          </h2>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <label htmlFor={`${chatId}-session`} className="font-medium">
                Cuộc trò chuyện
              </label>
              <select
                id={`${chatId}-session`}
                value={sessionId ?? ''}
                onChange={(event) => void openSession(event.target.value)}
                disabled={streaming !== null}
                className={`${selectClass} w-full min-w-0`}
              >
                <option value="">Cuộc trò chuyện mới</option>
                {sessions.data?.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.title}
                  </option>
                ))}
              </select>
            </div>
            {streaming !== null && (
              <Button variant="outline" onClick={() => stop.current?.abort()}>
                Dừng
              </Button>
            )}
          </div>
          {sessions.isError && (
            <p className="text-sm text-danger-foreground">
              Không tải được danh sách cuộc trò chuyện.{' '}
              <Button variant="link" className="h-auto p-0" onClick={() => void sessions.refetch()}>
                Thử lại
              </Button>
            </p>
          )}
          <Messages messages={messages} streaming={streaming} />
          {chatError && <Alert tone="danger">{chatError}</Alert>}
          <form
            aria-label="Gửi câu hỏi"
            onSubmit={(event) => void send(event)}
            className="flex flex-col gap-2"
          >
            <label htmlFor={`${chatId}-message`} className="font-medium">
              Câu hỏi cho trợ lý
            </label>
            <textarea
              id={`${chatId}-message`}
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={3}
              maxLength={4000}
              className="rounded-md border border-border-strong bg-surface p-3 text-base"
            />
            <div>
              <Button type="submit" disabled={streaming !== null || !text.trim()}>
                {streaming !== null ? 'Đang trả lời…' : 'Gửi'}
              </Button>
            </div>
          </form>
          <details open className="rounded-xl border border-border bg-surface p-4">
            <summary className="min-h-11 cursor-pointer content-center font-semibold">
              Soạn bộ đề
            </summary>
            <div className="mt-3">
              <GenerateForm
                request={request}
                onChange={setRequest}
                onSubmit={onGenerate}
                pending={generate.isPending}
                error={formError ?? (generate.isError ? generate.error.message : null)}
              />
            </div>
          </details>
        </section>

        <section aria-labelledby={`${chatId}-draft`} className="flex min-w-0 flex-col gap-3">
          <h2 id={`${chatId}-draft`} className="text-lg font-semibold">
            Bản nháp bộ đề
          </h2>
          {draftId ? (
            <DraftPanel draftId={draftId} topic={topic} sessionId={sessionId} onUsage={setUsage} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Bản nháp sẽ hiện ở đây khi trợ lý soạn xong. Bạn xem lại, sửa từng câu rồi bấm "Tạo
              đề"; trước đó chưa có câu hỏi hay đề nào được tạo.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
