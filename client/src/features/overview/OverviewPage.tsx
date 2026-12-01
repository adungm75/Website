import type { DraftSummary, ServerTimeResponse, SessionView } from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Button } from '@/components/ui/button';
import { apiFetch, type ApiError } from '@/lib/api';
import { formatSchoolClock, formatSchoolTime } from '@/lib/school-time';
import { termLabel, useSelectedTerm } from '@/lib/selected-term';
import { usePageTitle } from '@/lib/use-page-title';
import { SOURCE_LABELS } from '@/features/imports/labels';
import { STATE_LABELS } from '@/features/sessions/session-form';
import { overviewOf } from './overview';

/** Session states change with the clock, so the page asks again every minute. */
const REFRESH_MS = 60_000;

function Section({ title, id, children }: { title: string; id: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-border bg-surface p-4 text-center text-subtle">
      {children}
    </p>
  );
}

const list = 'divide-y divide-border rounded-xl border border-border bg-surface';
const label = (s: SessionView) => `${s.title}, ${s.classroom.name}`;

/** G1: what needs the teacher today, in the term chosen in the top bar (US-49). */
export function OverviewPage() {
  usePageTitle('Tổng quan');
  const { term, terms } = useSelectedTerm();
  const sessions = useQuery<SessionView[], ApiError>({
    queryKey: ['sessions', term?.id],
    queryFn: ({ signal }) =>
      apiFetch<SessionView[]>(`/sessions?termId=${encodeURIComponent(term!.id)}`, { signal }),
    enabled: term !== undefined,
    refetchInterval: REFRESH_MS,
  });
  // "Today" is the server's day at the school, not the device's; a minute late is fine here.
  const time = useQuery<ServerTimeResponse, ApiError>({
    queryKey: ['server-time'],
    queryFn: ({ signal }) => apiFetch<ServerTimeResponse>('/time', { signal }),
    refetchInterval: REFRESH_MS,
  });
  const drafts = useQuery<DraftSummary[], ApiError>({
    queryKey: ['drafts'],
    queryFn: ({ signal }) => apiFetch<DraftSummary[]>('/drafts', { signal }),
  });

  const overview = sessions.data && time.data ? overviewOf(sessions.data, time.data.epochMs) : null;
  // Only an error before any data replaces the lists; a failed refresh keeps the last ones.
  const failed =
    sessions.isError && !sessions.data
      ? { what: 'danh sách ca thi', query: sessions }
      : time.isError && !time.data
        ? { what: 'giờ máy chủ', query: time }
        : null;
  const stale = overview && (sessions.isError || time.isError);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold">Tổng quan</h1>
        <p className="mt-1 text-subtle">
          {term ? termLabel(term) : 'Chọn kì học ở thanh đầu trang.'}
        </p>
      </div>

      {terms.isError ? (
        <LoadError what="danh sách kì học" query={terms} />
      ) : terms.isSuccess && !term ? (
        <Empty>Chưa có kì học nào. Quản trị viên cần tạo năm học và kì học trước.</Empty>
      ) : failed ? (
        <LoadError what={failed.what} query={failed.query} />
      ) : !overview ? (
        <ListSkeleton />
      ) : (
        <>
          {stale && (
            <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-subtle">
              Không cập nhật được, đang hiển thị dữ liệu cũ.
              <Button
                variant="outline"
                onClick={() => void Promise.all([sessions.refetch(), time.refetch()])}
              >
                Thử lại
              </Button>
            </p>
          )}
          <Section title="Đang diễn ra" id="overview-ongoing">
            {overview.ongoing.length === 0 ? (
              <Empty>Không có ca thi nào đang diễn ra</Empty>
            ) : (
              <ul className={list}>
                {overview.ongoing.map((s) => (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{s.title}</p>
                      <p className="text-[13px] text-subtle">
                        {s.classroom.name} · {STATE_LABELS[s.state]} · Hạn cuối{' '}
                        {formatSchoolClock(s.endsAt)}
                      </p>
                    </div>
                    <Button asChild>
                      <Link to={`/gv/ca-thi/${s.id}/giam-sat`} aria-label={`Giám sát ${label(s)}`}>
                        Giám sát
                      </Link>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Ca thi hôm nay" id="overview-today">
            {overview.today.length === 0 ? (
              <Empty>Hôm nay không có ca thi nào</Empty>
            ) : (
              <ul className={list}>
                {overview.today.map((s) => (
                  <li key={s.id} className="px-4 py-3">
                    <p className="font-medium">
                      {s.title}{' '}
                      <span className="text-[13px] font-normal text-subtle">
                        · {STATE_LABELS[s.state]}
                      </span>
                    </p>
                    <p className="text-[13px] text-subtle">
                      {s.classroom.name} · Mở {formatSchoolTime(s.openAt)} · {s.durationMinutes}{' '}
                      phút
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}

      <Section title="Bản nháp chờ duyệt" id="overview-drafts">
        {drafts.isError ? (
          <LoadError what="danh sách bản nháp" query={drafts} />
        ) : !drafts.isSuccess ? (
          <ListSkeleton rows={1} />
        ) : drafts.data.length === 0 ? (
          <Empty>Không có bản nháp nào chờ duyệt</Empty>
        ) : (
          <ul className={list}>
            {drafts.data.map((draft) => (
              <li key={draft.id}>
                {/* The whole row is the link, so it is at least 44 px high. */}
                <Link
                  to={`/gv/nhap-de/${draft.id}`}
                  className="flex min-h-11 flex-wrap items-center gap-x-2 px-4 py-3 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span className="font-medium text-primary">
                    {draft.subject.code} · {SOURCE_LABELS[draft.source]} · {draft.questionCount} câu
                  </span>
                  <span className="text-[13px] text-subtle">
                    {draft.errorCount > 0 ? `${draft.errorCount} lỗi · ` : ''}
                    {formatSchoolTime(draft.createdAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
