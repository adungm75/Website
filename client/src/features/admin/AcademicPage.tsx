import type {
  AcademicYear,
  CreateSubjectInput,
  CreateTermInput,
  CreateYearInput,
  SchoolSettingsDto,
  SchoolType,
  Subject,
  Term,
  TermStatus,
  UpdateSchoolInput,
} from '@app/shared';
import { TERM_REOPEN_MESSAGE } from '@app/shared';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { TextField } from '@/components/ui/text-field';
import { type ApiError, apiFetch } from '@/lib/api';
import { serverFieldErrors } from '@/lib/form-errors';
import { useTerms } from '@/lib/school-config';
import { getTerms } from '@/lib/terms';
import { usePageTitle } from '@/lib/use-page-title';

const SCHOOL_TYPE_LABELS: Record<SchoolType, string> = {
  dai_hoc: 'Đại học',
  pho_thong: 'Phổ thông',
};
const TERM_STATUS_LABELS: Record<TermStatus, string> = {
  dang_hoc: 'Đang học',
  da_ket_thuc: 'Đã kết thúc',
};

/** `2026-08-01` → `01/08/2026`. */
const formatDay = (day: string) => day.split('-').reverse().join('/');
const formatPeriod = (item: { startDate: string; endDate: string }) =>
  `${formatDay(item.startDate)} – ${formatDay(item.endDate)}`;

function useList<T>(path: string) {
  return useQuery<T[], ApiError>({
    queryKey: ['admin', path],
    queryFn: ({ signal }) => apiFetch<T[]>(`/admin/${path}`, { signal }),
  });
}

/** Years, terms and subjects feed each other's lists and every picker of the app. */
function refreshAcademic(queryClient: QueryClient) {
  return Promise.all(
    [['admin'], ['terms'], ['subjects']].map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );
}

/**
 * Sends one form and keeps the server's refusals: messages per field when it names a field,
 * otherwise one message for the whole form.
 */
function useSave<Field extends string>(send: () => Promise<unknown>, onDone: () => void) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: send,
    onSuccess: async () => {
      await refreshAcademic(queryClient);
      onDone();
    },
  });
  const errors = serverFieldErrors<Field>(mutation.error);
  const formError =
    mutation.error && Object.keys(errors).length === 0 ? mutation.error.message : undefined;
  return { save: () => mutation.mutate(), pending: mutation.isPending, errors, formError };
}

function SelectField({
  label,
  error,
  hint,
  children,
  ...props
}: React.ComponentProps<'select'> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className="h-11 rounded-md border border-border-strong bg-surface px-3 text-base disabled:opacity-60"
        {...props}
      >
        {children}
      </select>
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-[13px] text-danger-foreground">
          {error}
        </p>
      )}
    </div>
  );
}

function EditorForm({
  label,
  formError,
  pending,
  onSave,
  onCancel,
  children,
}: {
  label: string;
  formError?: string;
  pending: boolean;
  onSave: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    onSave();
  }
  return (
    <form
      aria-label={label}
      onSubmit={onSubmit}
      className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4"
    >
      <p className="font-medium">{label}</p>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
      {formError && <Alert tone="danger">{formError}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          Lưu
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          Hủy
        </Button>
      </div>
    </form>
  );
}

function LoadError({ what, query }: { what: string; query: UseQueryResult<unknown, ApiError> }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-lg border border-border p-4"
    >
      <p className="font-medium">
        {query.error?.isNetworkError
          ? 'Không kết nối được tới máy chủ'
          : `Không tải được danh sách ${what}`}
      </p>
      <p className="text-subtle">{query.error?.message}</p>
      <Button variant="outline" onClick={() => void query.refetch()}>
        Thử lại
      </Button>
    </div>
  );
}

/** One block of Q2: a list with add, edit and remove. `T` is a year, a term or a subject. */
function ListSection<T extends { id: string }>({
  title,
  what,
  query,
  empty,
  describe,
  renderForm,
  remove,
}: {
  title: string;
  /** Lower-case name of one item: "năm học", "kì học", "môn học". */
  what: string;
  query: UseQueryResult<T[], ApiError>;
  empty: { title: string; hint: string };
  describe: (item: T) => { name: string; facts: ReactNode };
  renderForm: (item: T | null, close: () => void) => ReactNode;
  remove: (item: T) => Promise<unknown>;
}) {
  const headingId = useId();
  const queryClient = useQueryClient();
  // undefined: no form open; null: adding; an item: editing it.
  const [editing, setEditing] = useState<T | null | undefined>(undefined);
  const [removing, setRemoving] = useState<T | null>(null);
  const removal = useMutation({
    mutationFn: remove,
    onSuccess: () => refreshAcademic(queryClient),
    onSettled: () => setRemoving(null),
  });
  const close = () => setEditing(undefined);

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-base font-semibold">
          {title}
        </h2>
        {editing === undefined && query.isSuccess && (
          <Button variant="outline" onClick={() => setEditing(null)}>
            <Plus aria-hidden="true" />
            Thêm {what}
          </Button>
        )}
      </div>

      {editing === null && renderForm(null, close)}
      {removal.isError && <Alert tone="danger">{removal.error.message}</Alert>}

      {query.isPending ? (
        <ul aria-busy="true" aria-label="Đang tải danh sách" className="flex flex-col gap-2">
          {[0, 1].map((row) => (
            <li key={row} className="h-12 animate-pulse rounded-lg bg-muted" />
          ))}
        </ul>
      ) : query.isError ? (
        <LoadError what={what} query={query} />
      ) : query.data.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-4 text-center">
          <p className="font-medium">{empty.title}</p>
          <p className="mt-1 text-subtle">{empty.hint}</p>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {query.data.map((item) => {
            const { name, facts } = describe(item);
            // By id: a refetch replaces the objects and must not close an open form.
            return editing && editing.id === item.id ? (
              <li key={item.id} className="py-3">
                {renderForm(item, close)}
              </li>
            ) : (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{name}</p>
                  <div className="text-[13px] text-subtle">{facts}</div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="ghost"
                    aria-label={`Sửa ${name}`}
                    onClick={() => setEditing(item)}
                  >
                    <Pencil aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={`Xóa ${name}`}
                    onClick={() => setRemoving(item)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Xóa ${what}?`}
        description={
          <>
            <strong>{removing && describe(removing).name}</strong> sẽ bị xóa. Chỉ xóa được khi chưa
            có dữ liệu nào dùng đến.
          </>
        }
        confirmLabel="Xóa"
        busy={removal.isPending}
        onConfirm={() => removing && removal.mutate(removing)}
      />
    </section>
  );
}

function SchoolSection() {
  const headingId = useId();
  const queryClient = useQueryClient();
  const terms = useTerms();
  const school = useQuery<SchoolSettingsDto, ApiError>({
    queryKey: ['admin', 'school'],
    queryFn: ({ signal }) => apiFetch<SchoolSettingsDto>('/admin/school', { signal }),
  });
  const [draft, setDraft] = useState<UpdateSchoolInput | null>(null);
  const form = draft ?? {
    schoolType: school.data?.schoolType ?? 'dai_hoc',
    schoolName: school.data?.schoolName ?? '',
  };
  const update = useMutation({
    mutationFn: (body: UpdateSchoolInput) =>
      apiFetch<SchoolSettingsDto>('/admin/school', { method: 'PATCH', body }),
    onSuccess: async (saved) => {
      queryClient.setQueryData(['admin', 'school'], saved);
      setDraft(null);
      // The wording of every screen comes from the public configuration.
      await queryClient.invalidateQueries({ queryKey: ['config'] });
    },
  });
  const errors = serverFieldErrors<'schoolName'>(update.error);
  const preview = getTerms(form.schoolType);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    update.mutate(form);
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      <h2 id={headingId} className="text-base font-semibold">
        Trường
      </h2>
      {school.isPending ? (
        <div
          aria-busy="true"
          aria-label="Đang tải"
          className="h-32 animate-pulse rounded-lg bg-muted"
        />
      ) : school.isError ? (
        <LoadError what="cấu hình trường" query={school} />
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-medium">Loại trường</legend>
            <div className="flex flex-wrap gap-4">
              {(['dai_hoc', 'pho_thong'] as const).map((type) => (
                <label key={type} className="flex min-h-11 items-center gap-2">
                  <input
                    type="radio"
                    name="schoolType"
                    value={type}
                    checked={form.schoolType === type}
                    onChange={() => setDraft({ ...form, schoolType: type })}
                    className="size-5 accent-primary"
                  />
                  {SCHOOL_TYPE_LABELS[type]}
                </label>
              ))}
            </div>
            <p className="text-[13px] text-subtle">
              Tên gọi trên giao diện của mọi người dùng: {preview.learner}, {preview.teacher},{' '}
              {preview.class}.{preview !== terms && ' Thay đổi có hiệu lực sau khi lưu.'}
            </p>
          </fieldset>
          <TextField
            label="Tên trường"
            value={form.schoolName}
            onChange={(event) => setDraft({ ...form, schoolName: event.target.value })}
            error={errors.schoolName}
            maxLength={150}
            required
          />
          {update.isError && !errors.schoolName && (
            <Alert tone="danger">{update.error.message}</Alert>
          )}
          {update.isSuccess && !draft && <Alert tone="success">Đã lưu cấu hình trường.</Alert>}
          <div>
            <Button type="submit" disabled={update.isPending}>
              Lưu
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function YearForm({ item, onDone }: { item: AcademicYear | null; onDone: () => void }) {
  const [values, setValues] = useState<CreateYearInput>({
    name: item?.name ?? '',
    startDate: item?.startDate ?? '',
    endDate: item?.endDate ?? '',
  });
  const { save, pending, errors, formError } = useSave<keyof CreateYearInput>(
    () =>
      item
        ? apiFetch(`/admin/years/${item.id}`, { method: 'PATCH', body: values })
        : apiFetch('/admin/years', { method: 'POST', body: values }),
    onDone,
  );
  const set = (field: keyof CreateYearInput) => (event: { target: { value: string } }) =>
    setValues({ ...values, [field]: event.target.value });

  return (
    <EditorForm
      label={item ? 'Sửa năm học' : 'Thêm năm học'}
      formError={formError}
      pending={pending}
      onSave={save}
      onCancel={onDone}
    >
      <TextField
        label="Tên năm học"
        placeholder="2026–2027"
        value={values.name}
        onChange={set('name')}
        error={errors.name}
        required
      />
      <div className="hidden sm:block" />
      <TextField
        label="Ngày bắt đầu"
        type="date"
        value={values.startDate}
        onChange={set('startDate')}
        error={errors.startDate}
        required
      />
      <TextField
        label="Ngày kết thúc"
        type="date"
        value={values.endDate}
        onChange={set('endDate')}
        error={errors.endDate}
        required
      />
    </EditorForm>
  );
}

type TermField = keyof CreateTermInput;

function TermForm({
  item,
  years,
  onDone,
}: {
  item: Term | null;
  years: AcademicYear[];
  onDone: () => void;
}) {
  const terms = useTerms();
  const listId = useId();
  const [values, setValues] = useState({
    academicYearId: item?.academicYearId ?? '',
    name: item?.name ?? '',
    startDate: item?.startDate ?? '',
    endDate: item?.endDate ?? '',
    status: item?.status ?? ('dang_hoc' as TermStatus),
  });
  const { save, pending, errors, formError } = useSave<TermField>(() => {
    const { academicYearId, status, ...period } = values;
    return item
      ? apiFetch(`/admin/terms/${item.id}`, { method: 'PATCH', body: { ...period, status } })
      : apiFetch('/admin/terms', { method: 'POST', body: { academicYearId, ...period } });
  }, onDone);
  const set = (field: TermField) => (event: { target: { value: string } }) =>
    setValues({ ...values, [field]: event.target.value });

  return (
    <EditorForm
      label={item ? 'Sửa kì học' : 'Thêm kì học'}
      formError={formError}
      pending={pending}
      onSave={save}
      onCancel={onDone}
    >
      {item ? (
        <SelectField
          label="Trạng thái"
          value={values.status}
          onChange={set('status')}
          error={errors.status}
          // A finished term is read-only for good (section 8.2).
          disabled={item.status === 'da_ket_thuc'}
          hint={item.status === 'da_ket_thuc' ? TERM_REOPEN_MESSAGE : undefined}
        >
          {(['dang_hoc', 'da_ket_thuc'] as const).map((status) => (
            <option key={status} value={status}>
              {TERM_STATUS_LABELS[status]}
            </option>
          ))}
        </SelectField>
      ) : (
        <SelectField
          label="Năm học"
          value={values.academicYearId}
          onChange={set('academicYearId')}
          error={errors.academicYearId}
          required
        >
          <option value="">Chọn năm học</option>
          {years.map((year) => (
            <option key={year.id} value={year.id}>
              {year.name}
            </option>
          ))}
        </SelectField>
      )}
      <TextField
        label="Tên kì học"
        list={listId}
        value={values.name}
        onChange={set('name')}
        error={errors.name}
        required
      />
      <datalist id={listId}>
        {terms.termNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <TextField
        label="Ngày bắt đầu"
        type="date"
        value={values.startDate}
        onChange={set('startDate')}
        error={errors.startDate}
        required
      />
      <TextField
        label="Ngày kết thúc"
        type="date"
        value={values.endDate}
        onChange={set('endDate')}
        error={errors.endDate}
        required
      />
    </EditorForm>
  );
}

function SubjectForm({ item, onDone }: { item: Subject | null; onDone: () => void }) {
  const [values, setValues] = useState<CreateSubjectInput>({
    code: item?.code ?? '',
    name: item?.name ?? '',
  });
  const { save, pending, errors, formError } = useSave<keyof CreateSubjectInput>(
    () =>
      item
        ? apiFetch(`/admin/subjects/${item.id}`, { method: 'PATCH', body: values })
        : apiFetch('/admin/subjects', { method: 'POST', body: values }),
    onDone,
  );
  const set = (field: keyof CreateSubjectInput) => (event: { target: { value: string } }) =>
    setValues({ ...values, [field]: event.target.value });

  return (
    <EditorForm
      label={item ? 'Sửa môn học' : 'Thêm môn học'}
      formError={formError}
      pending={pending}
      onSave={save}
      onCancel={onDone}
    >
      <TextField
        label="Mã môn"
        placeholder="CNPM"
        value={values.code}
        onChange={set('code')}
        error={errors.code}
        maxLength={20}
        required
      />
      <TextField
        label="Tên môn"
        value={values.name}
        onChange={set('name')}
        error={errors.name}
        maxLength={150}
        required
      />
    </EditorForm>
  );
}

/** Q2: the kind and name of the school; academic years, terms and subjects. */
export function AcademicPage() {
  usePageTitle('Học vụ');
  const years = useList<AcademicYear>('years');
  const terms = useList<Term>('terms');
  const subjects = useList<Subject>('subjects');

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Học vụ</h1>
        <p className="mt-1 text-subtle">
          Mọi lớp và ca thi gắn với một kì học; ngân hàng câu hỏi gắn với môn học.
        </p>
      </div>

      <SchoolSection />

      <ListSection<AcademicYear>
        title="Năm học"
        what="năm học"
        query={years}
        empty={{ title: 'Chưa có năm học nào', hint: 'Thêm năm học, rồi thêm các kì học của nó.' }}
        describe={(year) => ({ name: year.name, facts: formatPeriod(year) })}
        renderForm={(item, close) => (
          <YearForm key={item?.id ?? 'new'} item={item} onDone={close} />
        )}
        remove={(year) => apiFetch(`/admin/years/${year.id}`, { method: 'DELETE' })}
      />

      <ListSection<Term>
        title="Kì học"
        what="kì học"
        query={terms}
        empty={{
          title: 'Chưa có kì học nào',
          hint: 'Hãy tạo năm học trước, rồi thêm kì học thuộc năm đó.',
        }}
        describe={(term) => ({
          // With its year, so "Sửa Học kì 1" is never ambiguous between two years.
          name: `${term.name} · ${term.academicYearName}`,
          facts: (
            <>
              {formatPeriod(term)} · <span>{TERM_STATUS_LABELS[term.status]}</span>
            </>
          ),
        })}
        renderForm={(item, close) => (
          <TermForm key={item?.id ?? 'new'} item={item} years={years.data ?? []} onDone={close} />
        )}
        remove={(term) => apiFetch(`/admin/terms/${term.id}`, { method: 'DELETE' })}
      />

      <ListSection<Subject>
        title="Môn học"
        what="môn học"
        query={subjects}
        empty={{ title: 'Chưa có môn học nào', hint: 'Thêm môn học để tạo lớp và câu hỏi.' }}
        describe={(subject) => ({ name: subject.name, facts: subject.code })}
        renderForm={(item, close) => (
          <SubjectForm key={item?.id ?? 'new'} item={item} onDone={close} />
        )}
        remove={(subject) => apiFetch(`/admin/subjects/${subject.id}`, { method: 'DELETE' })}
      />
    </div>
  );
}
