import type { ClassSummary, CreateClassInput, Subject } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { ArchiveAction } from '@/components/ArchiveAction';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { apiFetch, type ApiError } from '@/lib/api';
import { serverFieldErrors } from '@/lib/form-errors';
import { useTerms } from '@/lib/school-config';
import { termLabel, useSelectedTerm } from '@/lib/selected-term';
import { useMe } from '@/lib/session';
import { lower } from '@/lib/terms';
import { usePageTitle } from '@/lib/use-page-title';
import { JoinCode } from './JoinCode';

function CreateClassForm({ termId, onDone }: { termId: string; onDone: () => void }) {
  const terms = useTerms();
  const queryClient = useQueryClient();
  const subjectFieldId = useId();
  const admin = useMe().data?.role === 'quan_tri';
  const [teacherId, setTeacher] = useState('');
  const teachers = useQuery({
    queryKey: ['class-teachers'],
    queryFn: () =>
      apiFetch<{ id: string; name: string; code: string | null }[]>('/classes/teachers'),
    enabled: admin,
  });
  const [values, setValues] = useState({ name: '', subjectId: '' });
  const subjects = useQuery<Subject[], ApiError>({
    queryKey: ['subjects'],
    queryFn: ({ signal }) => apiFetch<Subject[]>('/subjects', { signal }),
  });
  const create = useMutation({
    mutationFn: (body: CreateClassInput) =>
      apiFetch<ClassSummary>('/classes', { method: 'POST', body }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['classes'] });
      onDone();
    },
  });
  const errors = serverFieldErrors<keyof CreateClassInput>(create.error);
  const formError =
    create.error && Object.keys(errors).length === 0 ? create.error.message : undefined;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create.mutate({ termId, ...values, ...(admin && { teacherId }) });
  }

  return (
    <form
      aria-label="Tạo lớp"
      onSubmit={onSubmit}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {admin && (
          <label className="flex flex-col gap-1.5 font-medium">
            {terms.teacher} phụ trách
            <select
              className="h-11 rounded-md border bg-surface px-3"
              required
              value={teacherId}
              onChange={(e) => setTeacher(e.target.value)}
            >
              <option value="">
                {teachers.isError ? 'Không tải được danh sách' : 'Chọn ' + lower(terms.teacher)}
              </option>
              {teachers.data?.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.name} {t.code}
                </option>
              ))}
            </select>
          </label>
        )}
        <TextField
          label={`Tên ${lower(terms.class)}`}
          placeholder={terms.classExample}
          value={values.name}
          onChange={(event) => setValues({ ...values, name: event.target.value })}
          error={errors.name}
          maxLength={150}
          required
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={subjectFieldId} className="font-medium">
            Môn học
          </label>
          <select
            id={subjectFieldId}
            value={values.subjectId}
            onChange={(event) => setValues({ ...values, subjectId: event.target.value })}
            aria-invalid={errors.subjectId ? true : undefined}
            aria-describedby={errors.subjectId ? `${subjectFieldId}-error` : undefined}
            disabled={!subjects.isSuccess}
            required
            className="h-11 rounded-md border border-border-strong bg-surface px-3 text-base"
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
          {errors.subjectId && (
            <p id={`${subjectFieldId}-error`} className="text-[13px] text-danger-foreground">
              {errors.subjectId}
            </p>
          )}
        </div>
      </div>
      {formError && <Alert tone="danger">{formError}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={create.isPending}>
          Tạo lớp
        </Button>
        <Button type="button" variant="outline" onClick={onDone} disabled={create.isPending}>
          Hủy
        </Button>
      </div>
    </form>
  );
}

/** G2: the classes of the term chosen in the top bar. */
export function ClassesPage() {
  usePageTitle('Lớp học');
  const terms = useTerms();
  const { term, terms: termList } = useSelectedTerm();
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const classes = useQuery<ClassSummary[], ApiError>({
    queryKey: ['classes', term?.id, archived],
    queryFn: ({ signal }) =>
      apiFetch<ClassSummary[]>(
        `/classes?termId=${encodeURIComponent(term!.id)}${archived ? '&archived=true' : ''}`,
        { signal },
      ),
    enabled: term !== undefined,
  });
  const open = term?.status === 'dang_hoc';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Lớp học</h1>
          <p className="mt-1 text-subtle">
            {term ? termLabel(term) : 'Chọn kì học ở thanh đầu trang.'}
          </p>
        </div>
        {open && !creating && (
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />
            Tạo lớp
          </Button>
        )}
      </div>

      <label className="flex items-center gap-2">
        <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
        Đã lưu trữ
      </label>
      {creating && term && open && (
        <CreateClassForm termId={term.id} onDone={() => setCreating(false)} />
      )}

      {termList.isError ? (
        <LoadError what="danh sách kì học" query={termList} />
      ) : termList.isSuccess && !term ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="font-medium">Chưa có kì học nào</p>
          <p className="mt-1 text-subtle">Quản trị viên cần tạo năm học và kì học trước.</p>
        </div>
      ) : classes.isError ? (
        <LoadError what="danh sách lớp" query={classes} />
      ) : !classes.isSuccess ? (
        <ListSkeleton />
      ) : archived && classes.data.length === 0 ? (
        <p>Chưa có lớp nào được lưu trữ.</p>
      ) : classes.data.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="font-medium">Chưa có lớp nào trong kì này</p>
          <p className="mt-1 text-subtle">
            {open
              ? `Tạo lớp rồi gửi mã tham gia để ${lower(terms.learner)} tự vào lớp.`
              : 'Kì này đã kết thúc nên không tạo lớp mới được.'}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {classes.data.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <Link
                  to={`/gv/lop/${item.id}`}
                  className="font-medium text-primary-strong hover:underline"
                >
                  {item.name}
                </Link>
                <p className="text-[13px] text-subtle">
                  {item.subject.name} · {item.memberCount} {lower(terms.learner)}
                </p>
              </div>
              {!archived && <JoinCode code={item.joinCode} />}
              <ArchiveAction resource="classes" row={item} name={item.name} closed={!open} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
