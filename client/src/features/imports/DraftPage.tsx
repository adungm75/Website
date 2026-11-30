import {
  QuestionValidator,
  type AiUsage,
  type CreatedExam,
  type DraftDetail,
  type NormalizedDraft,
  type DuplicateWarning,
  type QuestionDraft,
  type QuestionError,
  type ReadQuestion,
  type UpdateDraftInput,
} from '@app/shared';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { TextLink } from '@/components/ui/text-link';
import { TYPE_LABELS } from '@/features/questions/editor-model';
import { QuestionEditor } from '@/features/questions/QuestionEditor';
import { apiFetch, type ApiError } from '@/lib/api';
import { usePageTitle } from '@/lib/use-page-title';
import { ImportSteps } from './ImportSteps';
import { SOURCE_LABELS } from './labels';

const placeOf = (question: ReadQuestion) =>
  question.row !== undefined
    ? `hàng ${question.row}`
    : question.line !== undefined
      ? `dòng ${question.line}`
      : null;

function answerOf(question: ReadQuestion): string {
  const { correct } = question.draft as { correct?: unknown };
  if (typeof correct === 'string') return correct.toUpperCase();
  if (Array.isArray(correct)) return correct.map((id) => String(id).toUpperCase()).join(', ');
  return '';
}

/** The left half: the original, numbered, its wrong lines tinted with their messages. */
function OriginalText({ draft }: { draft: DraftDetail }) {
  if (draft.original === null) return null;
  const byRow = draft.source === 'excel';
  const messages = new Map<number, string[]>();
  for (const error of draft.errors) {
    const at = byRow ? error.row : error.line;
    if (at !== undefined) messages.set(at, [...(messages.get(at) ?? []), error.message]);
  }
  return (
    <section
      aria-label={byRow ? 'Các hàng của file' : 'Văn bản gốc'}
      className="min-w-0 rounded-xl border border-border bg-surface lg:max-h-[75vh] lg:overflow-auto"
    >
      <ol className="font-mono text-[13px]">
        {draft.original.split('\n').map((text, index) => {
          const number = index + 1;
          const wrong = messages.get(number);
          return (
            <li key={number} className={`flex gap-3 px-3 py-0.5 ${wrong ? 'bg-danger-soft' : ''}`}>
              <span
                aria-hidden
                className={`w-8 shrink-0 select-none text-right ${wrong ? 'text-foreground' : 'text-muted-foreground'}`}
              >
                {number}
              </span>
              <div className="min-w-0 flex-1">
                <span className="sr-only">{byRow ? `Hàng ${number}: ` : `Dòng ${number}: `}</span>
                <span className="whitespace-pre-wrap break-words">{text || ' '}</span>
                {wrong?.map((message) => (
                  <p key={message} className="font-sans text-danger-foreground">
                    ⚠ {message}
                  </p>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function duplicateText(warning: DuplicateWarning): string {
  return 'bankQuestionId' in warning.duplicateOf
    ? 'Trùng với một câu đã có trong ngân hàng của môn.'
    : `Trùng với câu ${warning.duplicateOf.question} của bản nháp.`;
}

/** One question of the draft: what was read, its errors, and its edit and delete buttons. */
function QuestionCard({
  number,
  question,
  errors,
  duplicate,
  subjectId,
  readOnly,
  busy,
  onChange,
  onDelete,
  onRegenerate,
  regenerating = false,
}: {
  number: number;
  question: ReadQuestion;
  errors: QuestionError[];
  duplicate?: DuplicateWarning;
  subjectId: string;
  readOnly: boolean;
  busy: boolean;
  onChange: (draft: QuestionDraft) => void;
  onDelete: () => void;
  /** "Tạo lại câu này", on a draft of the AI assistant (G5). */
  onRegenerate?: () => void;
  regenerating?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const place = placeOf(question);
  const answer = answerOf(question);
  const wrong = errors.length > 0;
  return (
    <li
      aria-label={`Câu ${number}`}
      className={`flex flex-col gap-2 rounded-xl border p-3 ${
        wrong ? 'border-danger-border bg-danger-soft' : 'border-border bg-surface'
      }`}
    >
      <p className={`text-[13px] ${wrong ? 'text-foreground' : 'text-muted-foreground'}`}>
        Câu {number}
        {place && ` · ${place}`} · {TYPE_LABELS[question.draft.type] ?? question.draft.type} ·{' '}
        {Number(question.draft.points).toLocaleString('vi-VN')} điểm
        {wrong && <span className="font-medium text-danger-foreground"> · Có lỗi</span>}
      </p>
      {editing ? (
        <QuestionEditor
          subjectId={subjectId}
          chapters={[]}
          initialDraft={question.draft as QuestionDraft}
          onDone={(draft) => {
            setEditing(false);
            onChange(draft);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <>
          <p className="whitespace-pre-line font-medium">
            {question.draft.stem || '(chưa có nội dung)'}
          </p>
          {answer && <p className="text-[13px]">Đáp án: {answer}</p>}
          {wrong && (
            <ul className="list-disc pl-5 text-[13px] text-danger-foreground">
              {errors.map((error, index) => (
                <li key={index}>{QuestionValidator.describe({ ...error, question: number })}</li>
              ))}
            </ul>
          )}
          {duplicate && (
            <p className="rounded-md border border-warning-border bg-warning-soft px-2 py-1 text-[13px]">
              ⚠ {duplicateText(duplicate)} Xóa câu này nếu không muốn thêm lần nữa.
            </p>
          )}
          {!readOnly && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setEditing(true)} disabled={busy}>
                Sửa
              </Button>
              <Button variant="outline" onClick={onDelete} disabled={busy}>
                Xóa
              </Button>
              {onRegenerate && (
                <Button variant="outline" onClick={onRegenerate} disabled={busy}>
                  {regenerating ? 'Đang tạo lại…' : 'Tạo lại câu này'}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </li>
  );
}

/** "Tạo đề": only once every question is right (US-45, criterion 2). */
function CreateExam({
  draft,
  blocked,
  onCreated,
}: {
  draft: DraftDetail;
  blocked: string | null;
  onCreated: (created: CreatedExam) => void;
}) {
  const [title, setTitle] = useState('');
  const create = useMutation<CreatedExam, ApiError, string>({
    mutationFn: (value) =>
      apiFetch<CreatedExam>(`/drafts/${draft.id}/create-exam`, {
        method: 'POST',
        body: { title: value },
      }),
    onSuccess: onCreated,
  });
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!blocked && title.trim()) create.mutate(title);
  }
  return (
    <form
      aria-label="Tạo đề"
      onSubmit={onSubmit}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      <TextField
        label="Tên đề"
        placeholder="Kiểm tra giữa kì"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        maxLength={200}
        required
      />
      {blocked && <p className="text-[13px] text-muted-foreground">{blocked}</p>}
      {create.isError && <Alert tone="danger">{create.error.message}</Alert>}
      <div>
        <Button type="submit" disabled={blocked !== null || create.isPending}>
          {create.isPending ? 'Đang tạo đề…' : 'Tạo đề'}
        </Button>
      </div>
    </form>
  );
}

/**
 * "Nhờ AI chuẩn hóa" (US-48): the original text rewritten by the AI in the convention, read and
 * checked again. Still a draft afterwards. Works with the mock when no real AI is configured.
 */
function NormalizeText({
  busy,
  normalize,
}: {
  busy: boolean;
  /** Held by the editor, which locks the cards while the AI is writing. */
  normalize: UseMutationResult<NormalizedDraft, ApiError, void>;
}) {
  const usage = useQuery<AiUsage, ApiError>({
    queryKey: ['ai-usage'],
    queryFn: ({ signal }) => apiFetch<AiUsage>('/ai/usage', { signal }),
  });
  const left = normalize.data
    ? new Set(normalize.data.draft.errors.map((error) => error.question)).size
    : null;
  return (
    <section
      aria-label="Nhờ AI chuẩn hóa"
      className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4"
    >
      <p className="text-sm">
        Văn bản chưa đúng mẫu? Trợ lý AI có thể viết lại văn bản gốc theo đúng quy ước rồi tách câu
        lại. Kết quả vẫn là bản nháp để bạn xem lại; các sửa trên thẻ sẽ được thay bằng kết quả mới.
        {usage.data && ` Tốn 1 lượt (đã dùng ${usage.data.used}/${usage.data.limit} hôm nay).`}
        {usage.data?.provider === 'mock' &&
          ' Chế độ thử: chưa cấu hình AI thật, trợ lý mẫu chỉ sửa vài lỗi thường gặp (như "a/", "Đáp án đúng là B").'}
      </p>
      {normalize.isError && <Alert tone="danger">{normalize.error.message}</Alert>}
      {/* With no error left this offer is gone; the counts above say it then. */}
      {left !== null && left > 0 && !normalize.isPending && (
        <Alert tone="info">Đã chuẩn hóa, còn {left} câu lỗi cần sửa tay.</Alert>
      )}
      <div>
        <Button
          variant="outline"
          onClick={() => normalize.mutate()}
          disabled={busy || normalize.isPending}
        >
          {normalize.isPending ? 'Trợ lý đang chuẩn hóa…' : 'Nhờ AI chuẩn hóa'}
        </Button>
      </div>
    </section>
  );
}

/**
 * A draft under review: its counts, "Tạo đề", the original and one card per question. Shared
 * by G4 and the assistant (G5), which adds "Tạo lại câu này" with `onRegenerate`.
 */
export function DraftEditor({
  draft,
  onRegenerate,
  regenerating = null,
  busy = false,
}: {
  draft: DraftDetail;
  onRegenerate?: (index: number) => void;
  /** The question being written again. */
  regenerating?: number | null;
  /** Something else is changing the draft. */
  busy?: boolean;
}) {
  const queryClient = useQueryClient();
  const [created, setCreated] = useState<CreatedExam | null>(null);
  const normalize = useMutation<NormalizedDraft, ApiError>({
    mutationFn: () =>
      apiFetch<NormalizedDraft>('/ai/normalize', { method: 'POST', body: { draftId: draft.id } }),
    onSuccess: (result) => {
      queryClient.setQueryData(['draft', draft.id], result.draft);
      queryClient.setQueryData(['ai-usage'], result.usage);
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: ['ai-usage'] }),
  });
  const save = useMutation<DraftDetail, ApiError, ReadQuestion[]>({
    mutationFn: (questions) =>
      apiFetch<DraftDetail>(`/drafts/${draft.id}`, {
        method: 'PATCH',
        body: { questions } as UpdateDraftInput,
      }),
    onSuccess: (detail) => queryClient.setQueryData(['draft', draft.id], detail),
  });

  const examId = created?.examId ?? draft.examId;
  const done = draft.status !== 'nhap' || created !== null;
  const wrong = new Set(draft.errors.map((error) => error.question));
  const valid = draft.questions.length - wrong.size;
  const blocked =
    draft.questions.length === 0
      ? 'Bản nháp không còn câu nào.'
      : wrong.size > 0
        ? 'Sửa hết các câu lỗi thì nút Tạo đề mới bật.'
        : busy || normalize.isPending
          ? 'Trợ lý AI đang làm việc trên bản nháp…'
          : save.isPending
            ? 'Đang lưu thay đổi…'
            : null;

  const replace = (index: number, next: ReadQuestion | null) =>
    save.mutate(
      draft.questions.flatMap((question, at) => (at !== index ? [question] : next ? [next] : [])),
    );

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground">
        {draft.subject.code} · {draft.subject.name} · {SOURCE_LABELS[draft.source]}
      </p>
      <ImportSteps current={done ? 3 : 2} />
      <p role="status" className="font-medium">
        {valid} câu hợp lệ · {wrong.size} câu lỗi
        {draft.duplicates.length > 0 && ` · ${draft.duplicates.length} câu trùng`}
      </p>
      {save.isError && <Alert tone="danger">{save.error.message}</Alert>}
      {!done && wrong.size > 0 && (draft.source === 'dan' || draft.source === 'word') && (
        <NormalizeText busy={busy || save.isPending} normalize={normalize} />
      )}

      {done && examId ? (
        <Alert tone="success">
          Đã tạo đề{created && ` với ${created.questionCount} câu`}.{' '}
          <TextLink to={`/gv/ca-thi/moi?examId=${examId}`}>Lên lịch ca thi</TextLink> ·{' '}
          <TextLink to={`/gv/de-thi/${examId}`}>Mở đề thi</TextLink>
        </Alert>
      ) : done ? (
        <Alert tone="info">Bản nháp này đã bị hủy.</Alert>
      ) : (
        <CreateExam
          draft={draft}
          blocked={blocked}
          onCreated={(exam) => {
            setCreated(exam);
            // The draft leaves the list of open drafts; the exam joins the list of exams.
            void queryClient.invalidateQueries({ queryKey: ['drafts'] });
            void queryClient.invalidateQueries({ queryKey: ['exams'] });
          }}
        />
      )}

      <div className={`grid gap-4 ${draft.original !== null ? 'lg:grid-cols-2' : ''}`}>
        <OriginalText draft={draft} />
        <ol aria-label="Các câu đã tách" className="flex min-w-0 flex-col gap-3">
          {draft.questions.map((question, index) => (
            <QuestionCard
              // Cards are replaced as a whole when the list is saved again.
              key={`${index}-${question.line ?? question.row ?? ''}-${String(question.draft.stem)}`}
              number={index + 1}
              question={question}
              errors={draft.errors.filter((error) => error.question === index + 1)}
              duplicate={draft.duplicates.find((warning) => warning.question === index + 1)}
              subjectId={draft.subject.id}
              readOnly={done}
              busy={busy || save.isPending || normalize.isPending}
              onChange={(next) => replace(index, { ...question, draft: next })}
              onDelete={() => replace(index, null)}
              {...(onRegenerate && {
                onRegenerate: () => onRegenerate(index),
                regenerating: regenerating === index,
              })}
            />
          ))}
        </ol>
      </div>
    </div>
  );
}

/** G4, steps 2 and 3 (US-45): the split preview of a draft, its edits and "Tạo đề". */
export function DraftPage() {
  usePageTitle('Xem trước bản nháp');
  const { draftId = '' } = useParams();
  const draft = useQuery<DraftDetail, ApiError>({
    queryKey: ['draft', draftId],
    queryFn: ({ signal }) => apiFetch<DraftDetail>(`/drafts/${draftId}`, { signal }),
  });
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Xem trước bản nháp</h1>
      {draft.isPending ? (
        <ListSkeleton rows={4} />
      ) : !draft.data ? (
        <LoadError what="bản nháp" query={draft} />
      ) : (
        <DraftEditor draft={draft.data} />
      )}
    </div>
  );
}
