import type { ClassDetail, ClassMember } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserMinus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { apiFetch, type ApiError } from '@/lib/api';
import { useTerms } from '@/lib/school-config';
import { termLabel, useSelectedTerm } from '@/lib/selected-term';
import { lower } from '@/lib/terms';
import { usePageTitle } from '@/lib/use-page-title';
import { AddLearners } from './AddLearners';
import { DeleteClass } from './DeleteClass';
import { JoinCode } from './JoinCode';

/** G2: one class with its join code and members. */
export function ClassDetailPage() {
  const id = String(useParams().id);
  const terms = useTerms();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { terms: termList } = useSelectedTerm();
  const [removing, setRemoving] = useState<ClassMember | null>(null);
  const detail = useQuery<ClassDetail, ApiError>({
    queryKey: ['classes', 'detail', id],
    queryFn: ({ signal }) => apiFetch<ClassDetail>(`/classes/${id}`, { signal }),
    retry: false,
  });
  usePageTitle(detail.data?.name ?? 'Chi tiết lớp');
  const remove = useMutation({
    mutationFn: (member: ClassMember) =>
      apiFetch(`/classes/${id}/members/${member.id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['classes'] }),
    onSettled: () => setRemoving(null),
  });

  if (!detail.isSuccess) {
    // Every page keeps its heading, also while loading or after an error.
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Chi tiết lớp</h1>
        {detail.isError ? <LoadError what="lớp này" query={detail} /> : <ListSkeleton />}
      </div>
    );
  }

  const row = detail.data;
  const term = termList.data?.find((item) => item.id === row.termId);
  const open = term?.status === 'dang_hoc';
  const learner = lower(terms.learner);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">{row.name}</h1>
          <p className="mt-1 text-subtle">
            {row.subject.code} · {row.subject.name}
            {term && ` · ${termLabel(term)}`}
          </p>
        </div>
        <DeleteClass
          row={row}
          termOpen={open}
          onDeleted={() => navigate('/gv/lop', { replace: true })}
        />
      </div>

      <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-4">
        <JoinCode code={row.joinCode} large />
        <p className="text-[13px] text-subtle">
          Gửi mã này cho {learner}: vào mục Lớp, nhập mã để tự vào lớp.
        </p>
      </div>

      {open && <AddLearners classId={row.id} />}

      <section aria-labelledby="members-heading" className="flex flex-col gap-2">
        <h2 id="members-heading" className="text-base font-semibold">
          Thành viên ({row.memberCount})
        </h2>
        {remove.isError && <Alert tone="danger">{remove.error.message}</Alert>}
        {row.members.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface p-6 text-center">
            <p className="font-medium">Chưa có {learner} nào</p>
            <p className="mt-1 text-subtle">Gửi mã tham gia để {learner} tự vào lớp.</p>
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {row.members.map((member) => (
              <li
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {member.name}
                    {member.pending && (
                      <span
                        title="Tạo từ danh sách lớp; người này chưa đăng nhập lần nào."
                        className="rounded-full border border-chip-border bg-chip px-2 py-0.5 text-xs font-medium text-chip-foreground"
                      >
                        Chờ kích hoạt
                      </span>
                    )}
                  </p>
                  <p className="text-[13px] break-all text-subtle">
                    {[member.email, member.code, member.homeClass].filter(Boolean).join(' · ') ||
                      '—'}
                  </p>
                </div>
                {open && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Xóa ${member.name} khỏi lớp`}
                    onClick={() => setRemoving(member)}
                  >
                    <UserMinus aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(isOpen) => !isOpen && setRemoving(null)}
        title="Xóa khỏi lớp?"
        description={
          <>
            <strong>{removing?.name}</strong> sẽ không còn thấy lớp này và các ca thi của lớp. Người
            đó vẫn vào lại được bằng mã tham gia.
          </>
        }
        confirmLabel="Xóa khỏi lớp"
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </div>
  );
}
