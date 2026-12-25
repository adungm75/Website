import type { SessionState, SessionView } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { DeleteAction } from '@/components/DeleteAction';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { apiFetch, type ApiError } from '@/lib/api';
import { formatSchoolTime } from '@/lib/school-time';
import { termLabel, useSelectedTerm } from '@/lib/selected-term';
import { useMe } from '@/lib/session';
import { usePageTitle } from '@/lib/use-page-title';
import { STATE_LABELS } from './session-form';

const chip = 'rounded-full border px-2 py-0.5 text-xs font-medium';
const STATE_STYLE: Record<SessionState, string> = {
  chua_giao: 'border-chip-border bg-chip text-chip-foreground',
  da_giao: 'border-chip-border bg-chip text-chip-foreground',
  dang_mo: 'border-primary/30 bg-primary-soft text-primary-strong',
  dong_vao_thi: 'border-primary/30 bg-primary-soft text-primary-strong',
  da_ket_thuc: 'border-border-strong bg-surface text-subtle',
  da_huy: 'border-border-strong bg-surface text-subtle line-through',
};

/** Sessions that can still change: not cancelled, not over. */
const isActive = (session: SessionView) =>
  session.state !== 'da_huy' && session.state !== 'da_ket_thuc';

/** The sessions of the term chosen in the top bar. */
export function SessionsPage() {
  usePageTitle('Ca thi');
  const queryClient = useQueryClient();
  const { term, terms } = useSelectedTerm();
  const admin = useMe().data?.role === 'quan_tri';
  const [cancelling, setCancelling] = useState<SessionView | null>(null);
  const sessions = useQuery<SessionView[], ApiError>({
    queryKey: ['sessions', term?.id],
    queryFn: ({ signal }) =>
      apiFetch<SessionView[]>(`/sessions?termId=${encodeURIComponent(term!.id)}`, { signal }),
    enabled: term !== undefined,
  });
  const cancel = useMutation({
    mutationFn: (session: SessionView) =>
      apiFetch<SessionView>(`/sessions/${session.id}/cancel`, { method: 'POST' }),
    onSuccess: (_data, session) => {
      queryClient.removeQueries({ queryKey: ['session', session.id] });
      return queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onSettled: () => setCancelling(null),
  });
  const open = term?.status === 'dang_hoc';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Ca thi</h1>
          <p className="mt-1 text-subtle">
            {term ? termLabel(term) : 'Chọn kì học ở thanh đầu trang.'}
          </p>
        </div>
        {open && (
          <Button asChild>
            <Link to="/gv/ca-thi/moi">
              <CalendarPlus aria-hidden="true" />
              Lên lịch ca thi
            </Link>
          </Button>
        )}
      </div>

      {cancel.isError && <Alert tone="danger">{cancel.error.message}</Alert>}

      {terms.isError ? (
        <LoadError what="danh sách kì học" query={terms} />
      ) : terms.isSuccess && !term ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="font-medium">Chưa có kì học nào</p>
          <p className="mt-1 text-subtle">Quản trị viên cần tạo năm học và kì học trước.</p>
        </div>
      ) : sessions.isError ? (
        <LoadError what="danh sách ca thi" query={sessions} />
      ) : !sessions.isSuccess ? (
        <ListSkeleton />
      ) : sessions.data.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="font-medium">Chưa có ca thi nào trong kì này</p>
          <p className="mt-1 text-subtle">
            {open
              ? 'Lên lịch để giao một đề đã sẵn sàng cho một hay nhiều lớp.'
              : 'Kì này đã kết thúc nên không giao bài mới được.'}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {sessions.data.map((session) => (
            <li
              key={session.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0 grow basis-64">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{session.title}</span>
                  <span className={`${chip} ${STATE_STYLE[session.state]}`}>
                    {STATE_LABELS[session.state]}
                  </span>
                </p>
                <p className="text-[13px] text-subtle">
                  {session.classroom.name} · Mở {formatSchoolTime(session.openAt)} · Đóng{' '}
                  {formatSchoolTime(session.closeAt)} · {session.durationMinutes} phút
                </p>
              </div>
              {(session.state === 'dang_mo' || session.state === 'dong_vao_thi') && (
                <Button asChild>
                  <Link
                    to={`/gv/ca-thi/${session.id}/giam-sat`}
                    aria-label={`Giám sát ${session.title}, ${session.classroom.name}`}
                  >
                    Giám sát
                  </Link>
                </Button>
              )}
              {(session.state === 'dang_mo' ||
                session.state === 'dong_vao_thi' ||
                session.state === 'da_ket_thuc') && (
                <Button variant="outline" asChild>
                  <Link
                    to={`/gv/ca-thi/${session.id}/ket-qua`}
                    aria-label={`Kết quả ${session.title}, ${session.classroom.name}`}
                  >
                    Kết quả
                  </Link>
                </Button>
              )}
              {isActive(session) && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" asChild>
                    <Link
                      to={`/gv/ca-thi/${session.id}/sua`}
                      aria-label={`Sửa lịch ${session.title}, ${session.classroom.name}`}
                    >
                      Sửa lịch
                    </Link>
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setCancelling(session)}
                    aria-label={`Hủy ca ${session.title}, ${session.classroom.name}`}
                  >
                    Hủy ca
                  </Button>
                </div>
              )}
              {admin && (
                <DeleteAction
                  path={`/sessions/${session.id}`}
                  label="Xóa ca"
                  name={`${session.title}, ${session.classroom.name}`}
                  description="Ca thi cùng mọi bài làm, điểm và ảnh vi phạm sẽ bị xóa vĩnh viễn, kể cả khi ca đang diễn ra. Lớp và đề thi được giữ nguyên. Không hoàn tác được."
                />
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(value) => !value && setCancelling(null)}
        title="Hủy ca thi?"
        description={
          <>
            Người học sẽ không còn thấy nút Vào thi của ca {cancelling?.title} (
            {cancelling?.classroom.name}). Không hoàn tác được; thao tác được ghi vào nhật ký.
          </>
        }
        confirmLabel="Hủy ca thi"
        busy={cancel.isPending}
        onConfirm={() => cancelling && cancel.mutate(cancelling)}
      />
    </div>
  );
}
