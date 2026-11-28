import type {
  BankQuestion,
  BankQuestionList,
  Difficulty,
  ExamDetail,
  ExamStatus,
  RandomPickInput,
  RandomPickResult,
  UpdateExamInput,
} from '@app/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ChevronLeft, Copy, Search, Shuffle, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectField } from '@/components/ui/select-field';
import { TextField } from '@/components/ui/text-field';
import { apiFetch, type ApiError } from '@/lib/api';
import { serverFieldErrors } from '@/lib/form-errors';
import { usePageTitle } from '@/lib/use-page-title';
import { DIFFICULTY_LABELS, KIND_LABELS, kindOf } from '../questions/editor-model';
import {
  addQuestions,
  fromExam,
  isChanged,
  move,
  toItems,
  totalPoints,
  type DraftItem,
} from './exam-draft';
import { ExamStatusChips } from './ExamStatusChips';

const BANK_PAGE_SIZE = 10;

type ItemAction = 'up' | 'down' | 'remove' | { points: string };

function ChapterAndDifficulty({
  chapters,
  chapter,
  difficulty,
  onChange,
}: {
  chapters: string[];
  chapter: string;
  difficulty: Difficulty | '';
  onChange: (patch: { chapter?: string; difficulty?: Difficulty | '' }) => void;
}) {
  return (
    <>
      <SelectField
        label="Chương"
        value={chapter}
        onChange={(value) => onChange({ chapter: value })}
      >
        <option value="">Mọi chương</option>
        {chapters.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Độ khó"
        value={difficulty}
        onChange={(value) => onChange({ difficulty: value as Difficulty | '' })}
      >
        <option value="">Mọi độ khó</option>
        {(Object.keys(DIFFICULTY_LABELS) as Difficulty[]).map((value) => (
          <option key={value} value={value}>
            {DIFFICULTY_LABELS[value]}
          </option>
        ))}
      </SelectField>
    </>
  );
}

/** Questions of the subject's bank, each with a button to add it. */
function BankPicker({
  subjectId,
  taken,
  onAdd,
}: {
  subjectId: string;
  taken: Set<string>;
  onAdd: (questions: BankQuestion[]) => void;
}) {
  const [filter, setFilter] = useState({ chapter: '', difficulty: '' as Difficulty | '', q: '' });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const bank = useQuery<BankQuestionList, ApiError>({
    queryKey: ['questions', subjectId, 'exam-picker', filter, page],
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({
        subjectId,
        page: String(page),
        pageSize: String(BANK_PAGE_SIZE),
      });
      for (const key of ['chapter', 'difficulty', 'q'] as const) {
        if (filter[key]) query.set(key, filter[key]);
      }
      return apiFetch<BankQuestionList>(`/questions?${query}`, { signal });
    },
    placeholderData: keepPreviousData,
  });
  const pageCount = bank.data ? Math.max(1, Math.ceil(bank.data.total / BANK_PAGE_SIZE)) : 1;

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setFilter((current) => ({ ...current, q: search.trim() }));
    setPage(1);
  }

  return (
    <section aria-labelledby="bank-picker" className="flex flex-col gap-3">
      <h2 id="bank-picker" className="font-semibold">
        Chọn từ ngân hàng
      </h2>
      <div className="grid grid-cols-2 gap-2">
        <ChapterAndDifficulty
          chapters={bank.data?.chapters ?? []}
          chapter={filter.chapter}
          difficulty={filter.difficulty}
          onChange={(patch) => {
            setFilter((current) => ({ ...current, ...patch }));
            setPage(1);
          }}
        />
      </div>
      <form onSubmit={onSearch} role="search" className="flex gap-2">
        <label htmlFor="exam-bank-search" className="sr-only">
          Tìm câu trong ngân hàng
        </label>
        <Input
          id="exam-bank-search"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Tìm câu trong ngân hàng"
          className="min-w-0 flex-1"
        />
        <Button type="submit" variant="outline" aria-label="Tìm">
          <Search aria-hidden="true" />
        </Button>
      </form>
      {bank.isPending ? (
        <ListSkeleton />
      ) : bank.isError ? (
        <LoadError what="ngân hàng câu hỏi" query={bank} />
      ) : bank.data.items.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface p-4 text-center text-subtle">
          Không có câu nào khớp.
        </p>
      ) : (
        <>
          <ul
            aria-label="Câu trong ngân hàng"
            className="divide-y divide-border rounded-xl border border-border bg-surface"
          >
            {bank.data.items.map((question) => (
              <li key={question.id} className="flex items-start gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 whitespace-pre-wrap">{question.draft.stem}</p>
                  <p className="text-[13px] text-subtle">
                    {[
                      KIND_LABELS[kindOf(question.draft)],
                      `${question.draft.points} điểm`,
                      question.draft.chapter,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <Button
                  variant="outline"
                  disabled={taken.has(question.id)}
                  onClick={() => onAdd([question])}
                  aria-label={`Thêm vào đề: ${question.draft.stem}`}
                >
                  {taken.has(question.id) ? 'Đã có' : 'Thêm'}
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] text-subtle">
              Trang {page}/{pageCount}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Trước
              </Button>
              <Button
                variant="outline"
                disabled={page >= pageCount}
                onClick={() => setPage(page + 1)}
              >
                Sau
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/** Draws N questions; they join the list and are saved with it. */
function RandomPick({
  examId,
  exclude,
  chapters,
  onPicked,
}: {
  examId: string;
  exclude: string[];
  chapters: string[];
  onPicked: (questions: BankQuestion[]) => void;
}) {
  const [values, setValues] = useState({
    count: '5',
    chapter: '',
    difficulty: '' as Difficulty | '',
  });
  const pick = useMutation({
    mutationFn: (body: RandomPickInput) =>
      apiFetch<RandomPickResult>(`/exams/${examId}/random-pick`, { method: 'POST', body }),
    onSuccess: (result) => onPicked(result.questions),
  });
  const errors = serverFieldErrors<'count'>(pick.error);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    pick.mutate({
      count: Number(values.count),
      exclude,
      ...(values.chapter && { chapter: values.chapter }),
      ...(values.difficulty && { difficulty: values.difficulty }),
    });
  }

  return (
    <form aria-label="Rút ngẫu nhiên" onSubmit={onSubmit} className="flex flex-col gap-3">
      <h2 className="font-semibold">Rút ngẫu nhiên</h2>
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2">
          <TextField
            label="Số câu"
            type="number"
            inputMode="numeric"
            min={1}
            max={200}
            value={values.count}
            onChange={(event) => setValues({ ...values, count: event.target.value })}
            error={errors.count}
            required
          />
        </div>
        <ChapterAndDifficulty
          chapters={chapters}
          chapter={values.chapter}
          difficulty={values.difficulty}
          onChange={(patch) => setValues((current) => ({ ...current, ...patch }))}
        />
      </div>
      {pick.error && !errors.count && <Alert tone="danger">{pick.error.message}</Alert>}
      {pick.isSuccess && (
        <Alert tone="info">Đã thêm {pick.data.questions.length} câu vào cuối đề. Nhớ lưu đề.</Alert>
      )}
      <Button type="submit" variant="outline" disabled={pick.isPending}>
        <Shuffle aria-hidden="true" />
        Rút và thêm vào đề
      </Button>
    </form>
  );
}

function ItemRow({
  item,
  index,
  count,
  locked,
  error,
  onChange,
}: {
  item: DraftItem;
  index: number;
  count: number;
  locked: boolean;
  error?: string;
  onChange: (action: ItemAction) => void;
}) {
  const pointsId = useId();
  const { draft } = item.question;
  return (
    <li className="flex flex-wrap items-start gap-3 px-4 py-3">
      <span className="mt-0.5 w-6 shrink-0 text-right font-semibold tabular-nums">
        {index + 1}.
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="line-clamp-2 whitespace-pre-wrap">{draft.stem}</p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-subtle">
          <span>{KIND_LABELS[kindOf(draft)]}</span>
          {draft.chapter && <span>· {draft.chapter}</span>}
          {!item.inBank && (
            <span className="rounded-full border border-border-strong px-2 py-0.5 text-xs">
              Không còn trong ngân hàng
            </span>
          )}
        </p>
        {error && <p className="mt-1 text-[13px] text-danger-foreground">{error}</p>}
      </div>
      <div className="flex items-center gap-1">
        <label htmlFor={pointsId} className="sr-only">
          Điểm câu {index + 1}
        </label>
        <Input
          id={pointsId}
          inputMode="decimal"
          value={item.points}
          onChange={(event) => onChange({ points: event.target.value })}
          disabled={locked}
          aria-invalid={error ? true : undefined}
          className="w-20 text-right"
        />
        <span className="text-[13px] text-subtle">điểm</span>
        {!locked && (
          <>
            <Button
              variant="ghost"
              type="button"
              size="icon"
              aria-label={`Đưa câu ${index + 1} lên`}
              disabled={index === 0}
              onClick={() => onChange('up')}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              type="button"
              size="icon"
              aria-label={`Đưa câu ${index + 1} xuống`}
              disabled={index === count - 1}
              onClick={() => onChange('down')}
            >
              <ArrowDown aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              type="button"
              size="icon"
              aria-label={`Bỏ câu ${index + 1} khỏi đề`}
              onClick={() => onChange('remove')}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

/** The editor of one loaded exam; it keeps its edits until they are saved. */
function ExamEditor({ exam }: { exam: ExamDetail }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [items, setItems] = useState<DraftItem[]>(() => fromExam(exam));
  const [details, setDetails] = useState({
    title: exam.title,
    description: exam.description ?? '',
  });
  const listChanged = isChanged(items, exam);
  const detailsChanged =
    details.title !== exam.title || details.description !== (exam.description ?? '');

  const onSaved = (saved: ExamDetail) => {
    queryClient.setQueryData(['exam', saved.id], saved);
    void queryClient.invalidateQueries({ queryKey: ['exams'] });
    void queryClient.invalidateQueries({ queryKey: ['questions'] });
    setItems(fromExam(saved));
    setDetails({ title: saved.title, description: saved.description ?? '' });
  };
  const save = useMutation({
    mutationFn: (body: UpdateExamInput) =>
      apiFetch<ExamDetail>(`/exams/${exam.id}`, { method: 'PATCH', body }),
    onSuccess: onSaved,
    // A session opened while the teacher was editing: reload so the page locks itself too.
    onError: (error: ApiError) => {
      if (error.code === 'EXAM_LOCKED') {
        void queryClient.invalidateQueries({ queryKey: ['exam', exam.id] });
      }
    },
  });
  const setStatus = useMutation({
    mutationFn: (status: ExamStatus) =>
      apiFetch<ExamDetail>(`/exams/${exam.id}`, { method: 'PATCH', body: { status } }),
    onSuccess: onSaved,
  });
  const duplicate = useMutation({
    mutationFn: () => apiFetch<ExamDetail>(`/exams/${exam.id}/duplicate`, { method: 'POST' }),
    onSuccess: async (copy) => {
      await queryClient.invalidateQueries({ queryKey: ['exams'] });
      await navigate(`/gv/de-thi/${copy.id}`);
    },
  });
  const errors = serverFieldErrors<string>(save.error);
  const fieldErrorShown = Object.keys(errors).length > 0;

  const update = (index: number, action: ItemAction) => {
    if (action === 'up' || action === 'down')
      setItems(move(items, index, action === 'up' ? -1 : 1));
    else if (action === 'remove') setItems(items.filter((_, i) => i !== index));
    else
      setItems(items.map((item, i) => (i === index ? { ...item, points: action.points } : item)));
  };

  function onSave(event: FormEvent) {
    event.preventDefault();
    save.mutate({
      ...(detailsChanged && { title: details.title, description: details.description }),
      ...(listChanged && !exam.locked && { items: toItems(items) }),
    });
  }

  const taken = new Set(items.map((item) => item.question.id));
  // Every chapter of the subject's bank, for the random draw.
  const chapters =
    useQuery<BankQuestionList, ApiError>({
      queryKey: ['questions', exam.subject.id, 'chapters'],
      queryFn: ({ signal }) =>
        apiFetch<BankQuestionList>(
          `/questions?subjectId=${encodeURIComponent(exam.subject.id)}&pageSize=1`,
          { signal },
        ),
      enabled: !exam.locked,
    }).data?.chapters ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Link to="/gv/de-thi" className="flex items-center gap-1 text-primary-strong hover:underline">
        <ChevronLeft aria-hidden="true" className="size-4" />
        Danh sách đề
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">{exam.title}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-subtle">
            <ExamStatusChips exam={exam} />
            <span>{exam.subject.name}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {exam.status === 'san_sang' && !listChanged && !detailsChanged && (
            <Button asChild>
              <Link to={`/gv/ca-thi/moi?examId=${exam.id}`}>Lên lịch ca thi</Link>
            </Button>
          )}
          <Button
            variant="outline"
            disabled={listChanged || detailsChanged || setStatus.isPending}
            onClick={() => setStatus.mutate(exam.status === 'nhap' ? 'san_sang' : 'nhap')}
          >
            {exam.status === 'nhap' ? 'Đánh dấu sẵn sàng' : 'Chuyển về nháp'}
          </Button>
          <Button
            variant="outline"
            disabled={duplicate.isPending}
            onClick={() => duplicate.mutate()}
          >
            <Copy aria-hidden="true" />
            Nhân bản
          </Button>
        </div>
      </div>

      {exam.locked && (
        <Alert tone="info">
          Đề đã có ca thi bắt đầu nên không sửa câu và điểm được, để bài đã làm luôn khớp với đề.
          Hãy nhân bản đề để sửa trên bản sao.
        </Alert>
      )}
      {setStatus.isError && <Alert tone="danger">{setStatus.error.message}</Alert>}
      {duplicate.isError && <Alert tone="danger">{duplicate.error.message}</Alert>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <form aria-label="Soạn đề" onSubmit={onSave} className="flex min-w-0 flex-col gap-4">
          <div className="grid gap-3 rounded-xl border border-border bg-surface p-4">
            <TextField
              label="Tên đề"
              value={details.title}
              onChange={(event) => setDetails({ ...details, title: event.target.value })}
              error={errors.title}
              maxLength={200}
              required
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="exam-description" className="font-medium">
                Mô tả (không bắt buộc)
              </label>
              <textarea
                id="exam-description"
                value={details.description}
                onChange={(event) => setDetails({ ...details, description: event.target.value })}
                maxLength={2000}
                rows={2}
                className="rounded-md border border-border-strong bg-surface px-3 py-2 text-base"
              />
            </div>
          </div>

          <section aria-labelledby="exam-items" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="exam-items" className="font-semibold">
                Câu hỏi trong đề
              </h2>
              <p className="text-subtle" aria-live="polite">
                {items.length} câu · Tổng {totalPoints(items)} điểm
              </p>
            </div>
            {items.length === 0 ? (
              <p className="rounded-xl border border-border bg-surface p-6 text-center text-subtle">
                Đề chưa có câu nào. Chọn câu từ ngân hàng hoặc rút ngẫu nhiên.
              </p>
            ) : (
              <ol className="divide-y divide-border rounded-xl border border-border bg-surface">
                {items.map((item, index) => (
                  <ItemRow
                    key={item.question.id}
                    item={item}
                    index={index}
                    count={items.length}
                    locked={exam.locked}
                    error={errors[`items.${index}.points`] ?? errors[`items.${index}.questionId`]}
                    onChange={(action) => update(index, action)}
                  />
                ))}
              </ol>
            )}
          </section>

          {save.isError && !fieldErrorShown && <Alert tone="danger">{save.error.message}</Alert>}
          {fieldErrorShown && (
            <Alert tone="danger">Có chỗ chưa hợp lệ, hãy xem các dòng được đánh dấu.</Alert>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={save.isPending || (!listChanged && !detailsChanged)}>
              Lưu đề
            </Button>
            {(listChanged || detailsChanged) && (
              <span className="text-[13px] text-subtle">Có thay đổi chưa lưu.</span>
            )}
          </div>
        </form>

        {!exam.locked && (
          <aside className="flex flex-col gap-6" aria-label="Thêm câu vào đề">
            <BankPicker
              subjectId={exam.subject.id}
              taken={taken}
              onAdd={(questions) => setItems(addQuestions(items, questions))}
            />
            <RandomPick
              examId={exam.id}
              exclude={[...taken]}
              chapters={chapters}
              onPicked={(questions) => setItems((current) => addQuestions(current, questions))}
            />
          </aside>
        )}
      </div>
    </div>
  );
}

/** G6: one exam, its questions in order with their points. */
export function ExamEditorPage() {
  const id = String(useParams().id);
  const exam = useQuery<ExamDetail, ApiError>({
    queryKey: ['exam', id],
    queryFn: ({ signal }) => apiFetch<ExamDetail>(`/exams/${id}`, { signal }),
  });
  usePageTitle(exam.data?.title ?? 'Soạn đề thi');

  if (!exam.isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Soạn đề thi</h1>
        {exam.isError ? <LoadError what="đề thi" query={exam} /> : <ListSkeleton />}
      </div>
    );
  }
  // A new key per exam: duplicating moves to another exam with fresh edits.
  return <ExamEditor key={exam.data.id} exam={exam.data} />;
}
