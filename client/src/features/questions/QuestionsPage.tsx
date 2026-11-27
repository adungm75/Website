import type {
  BankQuestion,
  BankQuestionList,
  Difficulty,
  QuestionSource,
  QuestionType,
  Subject,
} from '@app/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { apiFetch, type ApiError } from '@/lib/api';
import { useMe } from '@/lib/session';
import { usePageTitle } from '@/lib/use-page-title';
import { KIND_LABELS, kindOf } from './editor-model';
import { QuestionEditor } from './QuestionEditor';

const PAGE_SIZE = 20;

const TYPE_LABELS: Record<QuestionType, string> = {
  mot_dap_an: 'Một đáp án',
  nhieu_dap_an: 'Nhiều đáp án',
  keo_tha: 'Kéo thả',
  noi_cap: 'Nối cặp',
};
const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  de: 'Dễ',
  trung_binh: 'Trung bình',
  kho: 'Khó',
};
const SOURCE_LABELS: Record<QuestionSource, string> = {
  soan_tay: 'Soạn tay',
  nhap_file: 'Nhập từ file',
  ai: 'Trợ lý AI',
};

interface Filter {
  chapter: string;
  difficulty: Difficulty | '';
  type: QuestionType | '';
  source: QuestionSource | '';
  q: string;
  page: number;
}
const NO_FILTER: Filter = { chapter: '', difficulty: '', type: '', source: '', q: '', page: 1 };
const isFiltered = (filter: Filter) =>
  Boolean(filter.chapter || filter.difficulty || filter.type || filter.source || filter.q);

function bankUrl(subjectId: string, filter: Filter): string {
  const query = new URLSearchParams({
    subjectId,
    page: String(filter.page),
    pageSize: String(PAGE_SIZE),
  });
  for (const key of ['chapter', 'difficulty', 'type', 'source', 'q'] as const) {
    if (filter[key]) query.set(key, filter[key]);
  }
  return `/questions?${query}`;
}

function Picker({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 min-w-0 rounded-md border border-border-strong bg-surface px-2 text-base"
      >
        {children}
      </select>
    </div>
  );
}

function QuestionRow({
  question,
  canDelete,
  onEdit,
  onDelete,
}: {
  question: BankQuestion;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { draft } = question;
  const facts = [
    `${draft.points} điểm`,
    draft.chapter,
    draft.difficulty && DIFFICULTY_LABELS[draft.difficulty],
    question.createdBy.name,
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-chip-border bg-chip px-2 py-0.5 text-xs font-medium text-chip-foreground">
            {KIND_LABELS[kindOf(draft)]}
          </span>
          {question.examCount > 0 && (
            <span className="rounded-full border border-primary/30 bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary-strong">
              Đã dùng trong {question.examCount} đề
            </span>
          )}
        </p>
        <p className="mt-1 line-clamp-2 whitespace-pre-wrap">{draft.stem}</p>
        <p className="text-[13px] text-subtle">{facts.join(' · ')}</p>
      </div>
      <div className="flex gap-1">
        {question.canEdit && (
          <Button variant="ghost" size="icon" aria-label="Sửa câu hỏi" onClick={onEdit}>
            <Pencil aria-hidden="true" />
          </Button>
        )}
        {canDelete && (
          <Button variant="ghost" size="icon" aria-label="Xóa câu hỏi" onClick={onDelete}>
            <Trash2 aria-hidden="true" />
          </Button>
        )}
      </div>
    </li>
  );
}

/** G3: the question bank of a subject, with the editor for the four kinds of question. */
export function QuestionsPage() {
  usePageTitle('Ngân hàng câu hỏi');
  const me = useMe().data;
  const queryClient = useQueryClient();
  const [chosenSubject, setChosenSubject] = useState('');
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [search, setSearch] = useState('');
  // undefined: the list; null: a new question; a question: editing it.
  const [editing, setEditing] = useState<BankQuestion | null | undefined>(undefined);
  const [removing, setRemoving] = useState<BankQuestion | null>(null);

  const subjects = useQuery<Subject[], ApiError>({
    queryKey: ['subjects'],
    queryFn: ({ signal }) => apiFetch<Subject[]>('/subjects', { signal }),
  });
  const subjectId = chosenSubject || subjects.data?.[0]?.id || '';
  const bank = useQuery<BankQuestionList, ApiError>({
    queryKey: ['questions', subjectId, filter],
    queryFn: ({ signal }) => apiFetch<BankQuestionList>(bankUrl(subjectId, filter), { signal }),
    enabled: subjectId !== '',
    placeholderData: keepPreviousData,
  });
  const remove = useMutation({
    mutationFn: (question: BankQuestion) =>
      apiFetch(`/questions/${question.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      // The last question of a later page: show the page before instead of an empty one.
      if (bank.data?.items.length === 1 && filter.page > 1) {
        setFilter((current) => ({ ...current, page: current.page - 1 }));
      }
      return queryClient.invalidateQueries({ queryKey: ['questions'] });
    },
    onSettled: () => setRemoving(null),
  });

  const change = (patch: Partial<Filter>) =>
    setFilter((current) => ({ ...current, ...patch, page: 1 }));
  const canDelete = (question: BankQuestion) =>
    question.createdBy.id === me?.id || me?.role === 'quan_tri';
  function onSearch(event: FormEvent) {
    event.preventDefault();
    change({ q: search.trim() });
  }

  if (editing !== undefined && subjectId) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">{editing ? 'Sửa câu hỏi' : 'Thêm câu hỏi'}</h1>
        <QuestionEditor
          subjectId={subjectId}
          chapters={bank.data?.chapters ?? []}
          initial={editing ?? undefined}
          onSaved={() => {
            void queryClient.invalidateQueries({ queryKey: ['questions'] });
            setEditing(undefined);
          }}
          onCancel={() => setEditing(undefined)}
        />
      </div>
    );
  }

  const pageCount = bank.data ? Math.max(1, Math.ceil(bank.data.total / PAGE_SIZE)) : 1;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Ngân hàng câu hỏi</h1>
          <p className="mt-1 text-subtle">Câu hỏi gắn với môn học nên dùng lại được qua các kì.</p>
        </div>
        {subjectId && (
          <Button onClick={() => setEditing(null)}>
            <Plus aria-hidden="true" />
            Thêm câu hỏi
          </Button>
        )}
      </div>

      {subjects.isPending ? (
        <ListSkeleton />
      ) : subjects.isError ? (
        <LoadError what="danh sách môn học" query={subjects} />
      ) : subjects.data.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="font-medium">Chưa có môn học nào</p>
          <p className="mt-1 text-subtle">Quản trị viên cần thêm môn học trước.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <div className="col-span-2 md:col-span-1">
              <Picker
                label="Môn học"
                value={subjectId}
                onChange={(value) => {
                  setChosenSubject(value);
                  setFilter(NO_FILTER);
                  setSearch('');
                }}
              >
                {subjects.data.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.code} · {subject.name}
                  </option>
                ))}
              </Picker>
            </div>
            <Picker
              label="Chương"
              value={filter.chapter}
              onChange={(chapter) => change({ chapter })}
            >
              <option value="">Mọi chương</option>
              {bank.data?.chapters.map((chapter) => (
                <option key={chapter} value={chapter}>
                  {chapter}
                </option>
              ))}
            </Picker>
            <Picker
              label="Độ khó"
              value={filter.difficulty}
              onChange={(difficulty) => change({ difficulty: difficulty as Filter['difficulty'] })}
            >
              <option value="">Mọi độ khó</option>
              {(Object.keys(DIFFICULTY_LABELS) as Difficulty[]).map((value) => (
                <option key={value} value={value}>
                  {DIFFICULTY_LABELS[value]}
                </option>
              ))}
            </Picker>
            <Picker
              label="Loại câu"
              value={filter.type}
              onChange={(type) => change({ type: type as Filter['type'] })}
            >
              <option value="">Mọi loại</option>
              {(Object.keys(TYPE_LABELS) as QuestionType[]).map((value) => (
                <option key={value} value={value}>
                  {TYPE_LABELS[value]}
                </option>
              ))}
            </Picker>
            <Picker
              label="Nguồn"
              value={filter.source}
              onChange={(source) => change({ source: source as Filter['source'] })}
            >
              <option value="">Mọi nguồn</option>
              {(Object.keys(SOURCE_LABELS) as QuestionSource[]).map((value) => (
                <option key={value} value={value}>
                  {SOURCE_LABELS[value]}
                </option>
              ))}
            </Picker>
          </div>
          <form onSubmit={onSearch} role="search" className="flex gap-2">
            <label htmlFor="question-search" className="sr-only">
              Tìm trong nội dung câu hỏi
            </label>
            <Input
              id="question-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Tìm trong nội dung câu hỏi"
              className="min-w-0 flex-1"
            />
            <Button type="submit" variant="outline">
              <Search aria-hidden="true" />
              Tìm
            </Button>
          </form>

          {remove.isError && <Alert tone="danger">{remove.error.message}</Alert>}

          {bank.isPending ? (
            <ListSkeleton />
          ) : bank.isError ? (
            <LoadError what="ngân hàng câu hỏi" query={bank} />
          ) : bank.data.items.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-6 text-center">
              <p className="font-medium">Chưa có câu hỏi nào</p>
              <p className="mt-1 text-subtle">
                {isFiltered(filter)
                  ? 'Không có câu nào khớp bộ lọc; hãy bỏ bớt điều kiện.'
                  : 'Thêm câu hỏi đầu tiên cho môn này.'}
              </p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                {bank.data.items.map((question) => (
                  <QuestionRow
                    key={question.id}
                    question={question}
                    canDelete={canDelete(question)}
                    onEdit={() => setEditing(question)}
                    onDelete={() => setRemoving(question)}
                  />
                ))}
              </ul>
              <nav
                aria-label="Phân trang"
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <p className="text-subtle">
                  {bank.data.total} câu · Trang {bank.data.page}/{pageCount}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    disabled={filter.page <= 1}
                    onClick={() => setFilter((current) => ({ ...current, page: current.page - 1 }))}
                  >
                    Trước
                  </Button>
                  <Button
                    variant="outline"
                    disabled={filter.page >= pageCount}
                    onClick={() => setFilter((current) => ({ ...current, page: current.page + 1 }))}
                  >
                    Sau
                  </Button>
                </div>
              </nav>
            </>
          )}
        </>
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Xóa câu hỏi?"
        description={
          <>
            Câu hỏi sẽ không còn trong ngân hàng. Các đề và bài làm đã dùng câu này vẫn giữ nguyên.
            Thao tác được ghi vào nhật ký.
          </>
        }
        confirmLabel="Xóa"
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </div>
  );
}
