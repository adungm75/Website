import { scheduleGroupOf, type LearnerSession, type ScheduleGroup, type Term } from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select-field';
import { apiFetch, type ApiError } from '@/lib/api';
import { formatSchoolTime } from '@/lib/school-time';
import { termLabel } from '@/lib/selected-term';
import { usePageTitle } from '@/lib/use-page-title';

const GROUPS: { group: ScheduleGroup; title: string }[] = [
  { group: 'dang_mo', title: 'Đang mở' },
  { group: 'sap_toi', title: 'Sắp tới' },
  { group: 'da_qua', title: 'Đã qua' },
];

const ALL_TERMS = 'all';

function statusOf(session: LearnerSession): string {
  if (session.hasActiveAttempt) return 'Bạn đang làm dở bài này';
  switch (session.state) {
    case 'dang_mo':
      return session.attemptsUsed >= session.maxAttempts
        ? `Đã làm ${session.attemptsUsed}/${session.maxAttempts} lần`
        : `Đóng vào thi lúc ${formatSchoolTime(session.closeAt)}`;
    case 'da_giao':
    case 'chua_giao':
      return `Mở lúc ${formatSchoolTime(session.openAt)}`;
    case 'dong_vao_thi':
      return 'Đã hết giờ vào thi';
    case 'da_huy':
      return 'Ca thi đã bị hủy';
    case 'da_ket_thuc':
      return session.attemptsUsed > 0 ? 'Đã kết thúc · đã làm' : 'Đã kết thúc · không làm';
  }
}

function SessionRow({ session }: { session: LearnerSession }) {
  const canStart =
    session.hasActiveAttempt ||
    (session.state === 'dang_mo' && session.attemptsUsed < session.maxAttempts);
  const canPrepare = canStart || session.state === 'da_giao';
  const startLabel = session.hasActiveAttempt ? 'Làm tiếp' : 'Vào thi';
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{session.title}</p>
        <p className="text-[13px] text-subtle">
          {session.subjectName} · {session.classroom.name} · {session.durationMinutes} phút
        </p>
        <p className="text-[13px]">{statusOf(session)}</p>
      </div>
      {canPrepare && (
        <Button asChild variant={canStart ? 'default' : 'outline'}>
          <Link to={`/ca-thi/${session.id}/chuan-bi`}>
            {canStart ? startLabel : 'Xem chi tiết'}
          </Link>
        </Button>
      )}
    </li>
  );
}

/** H1: the learner's sessions, grouped into open, coming and past (US-25). */
export function SchedulePage() {
  usePageTitle('Lịch thi');
  const terms = useQuery<Term[], ApiError>({
    queryKey: ['terms'],
    queryFn: ({ signal }) => apiFetch<Term[]>('/terms', { signal }),
  });
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  // The current term by default; everything when the school has none open.
  const termId = chosen ?? terms.data?.find((term) => term.status === 'dang_hoc')?.id ?? ALL_TERMS;
  const sessions = useQuery<LearnerSession[], ApiError>({
    queryKey: ['schedule', termId],
    queryFn: ({ signal }) =>
      apiFetch<LearnerSession[]>(
        termId === ALL_TERMS ? '/me/schedule' : `/me/schedule?termId=${encodeURIComponent(termId)}`,
        { signal },
      ),
    enabled: terms.isSuccess || terms.isError,
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-xl font-semibold">Lịch thi</h1>
        {terms.isSuccess && terms.data.length > 0 && (
          <div className="w-full sm:w-72">
            <SelectField label="Kì học" value={termId} onChange={setChosen}>
              <option value={ALL_TERMS}>Mọi kì</option>
              {terms.data.map((term) => (
                <option key={term.id} value={term.id}>
                  {termLabel(term)}
                </option>
              ))}
            </SelectField>
          </div>
        )}
      </div>

      {sessions.isError ? (
        <LoadError what="lịch thi" query={sessions} />
      ) : !sessions.isSuccess ? (
        <ListSkeleton />
      ) : sessions.data.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          {termId === ALL_TERMS ? (
            <>
              <p className="font-medium">Chưa có ca thi nào</p>
              <p className="mt-1 text-subtle">
                Ca thi hiện ra ở đây khi được giao cho lớp của bạn. Chưa vào lớp nào?
              </p>
              <Button asChild variant="outline" className="mt-3">
                <Link to="/lop">Vào lớp bằng mã tham gia</Link>
              </Button>
            </>
          ) : (
            <>
              <p className="font-medium">Kì này chưa có ca thi nào</p>
              <Button variant="outline" className="mt-3" onClick={() => setChosen(ALL_TERMS)}>
                Xem mọi kì
              </Button>
            </>
          )}
        </div>
      ) : (
        GROUPS.map(({ group, title }) => {
          const items = sessions.data.filter((session) => scheduleGroupOf(session) === group);
          // The latest first among the past ones; the soonest first otherwise.
          if (group === 'da_qua') items.reverse();
          if (items.length === 0) return null;
          return (
            <section key={group} aria-labelledby={`group-${group}`} className="flex flex-col gap-2">
              <h2 id={`group-${group}`} className="font-semibold">
                {title} ({items.length})
              </h2>
              <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                {items.map((session) => (
                  <SessionRow key={session.id} session={session} />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
