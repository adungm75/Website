import type { JoinClassInput, LearnerClass } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { apiFetch, type ApiError } from '@/lib/api';
import { useTerms } from '@/lib/school-config';
import { lower } from '@/lib/terms';
import { usePageTitle } from '@/lib/use-page-title';

const MY_CLASSES_KEY = ['me', 'classes'];

/** H2: the learner's classes and joining one with its code. */
export function MyClassesPage() {
  usePageTitle('Lớp của tôi');
  const queryClient = useQueryClient();
  const teacher = lower(useTerms().teacher);
  const [code, setCode] = useState('');
  const classes = useQuery<LearnerClass[], ApiError>({
    queryKey: MY_CLASSES_KEY,
    queryFn: ({ signal }) => apiFetch<LearnerClass[]>('/me/classes', { signal }),
  });
  const join = useMutation({
    mutationFn: (body: JoinClassInput) =>
      apiFetch<LearnerClass>('/classes/join', { method: 'POST', body }),
    onSuccess: async () => {
      setCode('');
      await queryClient.invalidateQueries({ queryKey: MY_CLASSES_KEY });
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    join.mutate({ code });
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Lớp của tôi</h1>

      <form
        onSubmit={onSubmit}
        className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
      >
        <TextField
          label="Mã tham gia"
          hint={`Mã do ${teacher} gửi, ví dụ K7M2Q9XA.`}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          error={join.error?.message}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={20}
          required
        />
        {join.isSuccess && <Alert tone="success">Đã vào lớp {join.data.name}.</Alert>}
        <div>
          <Button type="submit" disabled={join.isPending}>
            Vào lớp
          </Button>
        </div>
      </form>

      {classes.isPending ? (
        <ListSkeleton />
      ) : classes.isError ? (
        <LoadError what="danh sách lớp" query={classes} />
      ) : classes.data.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="font-medium">Bạn chưa vào lớp nào</p>
          <p className="mt-1 text-subtle">Nhập mã tham gia mà {teacher} gửi để vào lớp.</p>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {classes.data.map((item) => (
            <li key={item.id} className="px-4 py-3">
              <p className="font-medium">{item.name}</p>
              <p className="text-[13px] text-subtle">{item.subject.name}</p>
              <p className="text-[13px] text-subtle">
                {item.teacherName} · {item.termName}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
