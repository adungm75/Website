import { XLSX_CONTENT_TYPE, type HomeClassResult, type RosterImportResult } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { apiFetch, type ApiError } from '@/lib/api';
import { useTerms } from '@/lib/school-config';
import { lower } from '@/lib/terms';

/** G2, US-15: upload a class list or add a whole home class to one class. */
export function AddLearners({ classId }: { classId: string }) {
  const terms = useTerms();
  const learner = lower(terms.learner);
  const queryClient = useQueryClient();
  const fileId = useId();
  const listId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [homeClass, setHomeClass] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['classes'] });

  const homeClasses = useQuery<string[], ApiError>({
    queryKey: ['home-classes'],
    queryFn: ({ signal }) => apiFetch<string[]>('/home-classes', { signal }),
  });
  const upload = useMutation({
    mutationFn: (chosen: File) =>
      apiFetch<RosterImportResult>(`/classes/${classId}/members/import`, {
        method: 'POST',
        // Some systems give .xlsx files no type; the server reads the bytes either way.
        file: chosen.type ? chosen : new Blob([chosen], { type: XLSX_CONTENT_TYPE }),
      }),
    onSuccess: refresh,
  });
  const addHomeClass = useMutation({
    mutationFn: (value: string) =>
      apiFetch<HomeClassResult>(`/classes/${classId}/members/home-class`, {
        method: 'POST',
        body: { homeClass: value },
      }),
    onSuccess: refresh,
  });

  function onUpload(event: FormEvent) {
    event.preventDefault();
    if (file) upload.mutate(file);
  }
  function onAddHomeClass(event: FormEvent) {
    event.preventDefault();
    addHomeClass.mutate(homeClass);
  }

  const imported = upload.data;
  return (
    <section aria-labelledby={`${fileId}-heading`} className="flex flex-col gap-3">
      <h2 id={`${fileId}-heading`} className="text-base font-semibold">
        Thêm {learner}
      </h2>
      <div className="grid gap-3 md:grid-cols-2">
        <form
          onSubmit={onUpload}
          className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor={fileId} className="font-medium">
              File danh sách (.xlsx)
            </label>
            <input
              id={fileId}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              aria-describedby={`${fileId}-hint`}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              className="min-h-11 text-sm file:mr-3 file:h-11 file:rounded-md file:border file:border-border-strong file:bg-surface file:px-3"
            />
            <p id={`${fileId}-hint`} className="text-xs text-muted-foreground">
              Dòng đầu là tên cột: Họ tên, và {terms.learnerCode.toLocaleLowerCase('vi')} hoặc
              Email; thêm Ngày sinh, {terms.homeClass} nếu có. Người chưa có tài khoản sẽ được tạo
              tài khoản chờ kích hoạt. Mã có số 0 ở đầu thì định dạng cột mã là Text để Excel không
              bỏ mất số 0.
            </p>
          </div>
          {upload.isError && <Alert tone="danger">{upload.error.message}</Alert>}
          {imported && imported.added + imported.created + imported.alreadyMembers > 0 && (
            <Alert tone="success">
              Đã thêm {imported.added + imported.created} {learner}
              {imported.created > 0 && `, trong đó ${imported.created} tài khoản chờ kích hoạt`}
              {imported.alreadyMembers > 0 && `; ${imported.alreadyMembers} người đã có trong lớp`}.
            </Alert>
          )}
          {imported && imported.errors.length > 0 && (
            <div className="rounded-lg border border-danger-border bg-danger-soft p-3">
              <p className="font-medium text-danger-foreground">
                {imported.errors.length} hàng chưa nhập, hãy sửa trong file rồi tải lại:
              </p>
              <ul aria-label="Các hàng chưa nhập" className="mt-1 list-disc pl-5 text-[13px]">
                {imported.errors.map((error) => (
                  <li key={error.row}>
                    Hàng {error.row}: {error.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <Button type="submit" disabled={!file || upload.isPending}>
              Tải lên
            </Button>
          </div>
        </form>

        <form
          onSubmit={onAddHomeClass}
          className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
        >
          <TextField
            label={terms.homeClass}
            placeholder={terms.homeClassExample}
            hint={`Thêm mọi ${learner} có ${lower(terms.homeClass)} này.`}
            list={listId}
            value={homeClass}
            onChange={(event) => setHomeClass(event.target.value)}
            error={addHomeClass.error?.message}
            maxLength={50}
            required
          />
          <datalist id={listId}>
            {homeClasses.data?.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          {addHomeClass.data && (
            <Alert tone="success">
              Đã thêm {addHomeClass.data.added} {learner}
              {addHomeClass.data.alreadyMembers > 0 &&
                `; ${addHomeClass.data.alreadyMembers} người đã có trong lớp`}
              .
            </Alert>
          )}
          <div>
            <Button type="submit" disabled={addHomeClass.isPending}>
              Thêm cả lớp
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}
