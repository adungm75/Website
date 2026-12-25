import type { CreateExamInput, ExamDetail, ExamSummary, Subject } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Plus } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { DeleteAction } from '@/components/DeleteAction';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { apiFetch, type ApiError } from '@/lib/api';
import { serverFieldErrors } from '@/lib/form-errors';
import { useMe } from '@/lib/session';
import { usePageTitle } from '@/lib/use-page-title';
import { ExamStatusChips } from './ExamStatusChips';

function CreateExamForm({ onDone }: { onDone: () => void }) {
  const navigate = useNavigate();
  const subjectFieldId = useId();
  const [values, setValues] = useState({ title: '', subjectId: '' });
  const subjects = useQuery<Subject[], ApiError>({
    queryKey: ['subjects'],
    queryFn: ({ signal }) => apiFetch<Subject[]>('/subjects', { signal }),
  });
  const create = useMutation({
    mutationFn: (body: CreateExamInput) => apiFetch<ExamDetail>('/exams', { method: 'POST', body }),
    onSuccess: (exam) => navigate(`/gv/de-thi/${exam.id}`),
  });
  const errors = serverFieldErrors<keyof CreateExamInput>(create.error);
  const formError =
    create.error && Object.keys(errors).length === 0 ? create.error.message : undefined;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create.mutate(values);
  }

  return (
    <form
      aria-label="Tạo đề thi"
      onSubmit={onSubmit}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Tên đề"
          placeholder="Kiểm tra giữa kì"
          value={values.title}
          onChange={(event) => setValues({ ...values, title: event.target.value })}
          error={errors.title}
          maxLength={200}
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
          Tạo và soạn câu
        </Button>
        <Button type="button" variant="outline" onClick={onDone} disabled={create.isPending}>
          Hủy
        </Button>
      </div>
    </form>
  );
}

/** G6: the exams of the signed-in teacher (every exam for an administrator). */
export function ExamsPage() {
  usePageTitle('Đề thi');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const admin = useMe().data?.role === 'quan_tri';
  const [creating, setCreating] = useState(false);
  const exams = useQuery<ExamSummary[], ApiError>({
    queryKey: ['exams'],
    queryFn: ({ signal }) => apiFetch<ExamSummary[]>('/exams', { signal }),
  });
  const duplicate = useMutation({
    mutationFn: (exam: ExamSummary) =>
      apiFetch<ExamDetail>(`/exams/${exam.id}/duplicate`, { method: 'POST' }),
    onSuccess: async (copy) => {
      await queryClient.invalidateQueries({ queryKey: ['exams'] });
      await navigate(`/gv/de-thi/${copy.id}`);
    },
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Đề thi</h1>
          <p className="mt-1 text-subtle">
            Đề gồm các câu lấy từ ngân hàng của một môn, mỗi câu có điểm riêng.
          </p>
        </div>
        {!creating && (
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />
            Tạo đề
          </Button>
        )}
      </div>

      {creating && <CreateExamForm onDone={() => setCreating(false)} />}
      {duplicate.isError && <Alert tone="danger">{duplicate.error.message}</Alert>}

      {exams.isPending ? (
        <ListSkeleton />
      ) : exams.isError ? (
        <LoadError what="danh sách đề thi" query={exams} />
      ) : exams.data.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="font-medium">Chưa có đề thi nào</p>
          <p className="mt-1 text-subtle">Tạo đề rồi chọn câu từ ngân hàng hoặc rút ngẫu nhiên.</p>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {exams.data.map((exam) => (
            <li
              key={exam.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0 grow basis-64">
                <Link
                  to={`/gv/de-thi/${exam.id}`}
                  className="font-medium text-primary-strong hover:underline"
                >
                  {exam.title}
                </Link>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-subtle">
                  <ExamStatusChips exam={exam} />
                  <span>
                    {exam.subject.name} · {exam.questionCount} câu · {exam.totalPoints} điểm
                  </span>
                </p>
              </div>
              <Button
                variant="outline"
                disabled={duplicate.isPending}
                onClick={() => duplicate.mutate(exam)}
                aria-label={`Nhân bản ${exam.title}`}
              >
                <Copy aria-hidden="true" />
                Nhân bản
              </Button>
              {(admin || !exam.used) && (
                <DeleteAction
                  path={`/exams/${exam.id}`}
                  label="Xóa đề"
                  name={exam.title}
                  description={
                    exam.used
                      ? 'Mọi ca thi dùng đề này cùng bài làm, điểm và ảnh vi phạm sẽ bị xóa vĩnh viễn, kể cả ca đang diễn ra. Các câu hỏi vẫn còn trong ngân hàng. Không hoàn tác được.'
                      : 'Đề sẽ bị xóa vĩnh viễn. Các câu hỏi vẫn còn trong ngân hàng.'
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
