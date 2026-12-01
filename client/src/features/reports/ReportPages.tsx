import {
  RESULT_STATUS_LABELS,
  SUBMIT_METHOD_LABELS,
  VIOLATION_LABELS,
  type ClassSummary,
  type SessionResults,
  type TermReport,
} from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { SelectField } from '@/components/ui/select-field';
import { apiFetch, type ApiError } from '@/lib/api';
import { useTerms } from '@/lib/school-config';
import { formatSchoolTime } from '@/lib/school-time';
import { termLabel, useSelectedTerm } from '@/lib/selected-term';
import { usePageTitle } from '@/lib/use-page-title';
import { STATE_LABELS } from '@/features/sessions/session-form';

/** `7,5`: Vietnamese decimals, at most two digits. */
const num = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const orDash = (value: number | null) => (value === null ? '–' : num(value));

const card = 'rounded-xl border border-border bg-surface';

function Stat({ children }: { children: ReactNode }) {
  return <p className={`${card} px-4 py-3 font-medium`}>{children}</p>;
}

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

/** G9 `/gv/ca-thi/:id/ket-qua` (US-50): scores, each question, violations, Excel. */
export function SessionResultsPage() {
  const id = String(useParams().id);
  const results = useQuery<SessionResults, ApiError>({
    queryKey: ['session-results', id],
    queryFn: ({ signal }) => apiFetch<SessionResults>(`/sessions/${id}/results`, { signal }),
  });
  const session = results.data?.session;
  const terms = useTerms();
  usePageTitle('Kết quả ca thi');

  if (!results.data) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Kết quả ca thi</h1>
        {results.isError ? <LoadError what="kết quả ca thi" query={results} /> : <ListSkeleton />}
      </div>
    );
  }
  const { summary, rows, questions, violations } = results.data;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">
            {session!.title} · {session!.classroomName}
          </h1>
          <p className="mt-1 text-subtle">
            {session!.examTitle} · Mở {formatSchoolTime(session!.openAt)} ·{' '}
            {STATE_LABELS[session!.state]}
          </p>
        </div>
        <a
          href={`/api/sessions/${id}/results.xlsx`}
          download
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-4 font-medium hover:bg-muted"
        >
          <Download aria-hidden className="size-4" />
          Xuất Excel
        </a>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat>
          Đã nộp {summary.submitted}/{summary.members}
        </Stat>
        <Stat>Trung bình {orDash(summary.average10)}</Stat>
        <Stat>Cao nhất {orDash(summary.highest10)}</Stat>
        <Stat>Thấp nhất {orDash(summary.lowest10)}</Stat>
      </div>

      <Section title="Bảng điểm" id="results-scores">
        {/* Wide on purpose: it scrolls sideways inside its box on a phone, not the page. */}
        <div className={`${card} overflow-x-auto`}>
          <table aria-labelledby="results-scores" className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-[13px] text-subtle">
              <tr>
                {[
                  terms.learnerCode,
                  'Họ tên',
                  'Trạng thái',
                  'Điểm',
                  'Thang 10',
                  'Giờ nộp',
                  'Cách nộp',
                  'Vi phạm',
                ].map((name) => (
                  <th key={name} scope="col" className="px-3 py-2 font-medium">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => (
                <tr key={row.learner.id}>
                  <td className="px-3 py-2">{row.learner.code ?? '–'}</td>
                  <td className="px-3 py-2 font-medium">{row.learner.name}</td>
                  <td className="px-3 py-2">{RESULT_STATUS_LABELS[row.status]}</td>
                  <td className="px-3 py-2">
                    {row.score === null ? '–' : `${num(row.score)}/${num(row.maxScore ?? 0)}`}
                  </td>
                  <td className="px-3 py-2">{orDash(row.scale10)}</td>
                  <td className="px-3 py-2">
                    {row.submittedAt ? formatSchoolTime(row.submittedAt) : '–'}
                  </td>
                  <td className="px-3 py-2">
                    {row.submitMethod ? SUBMIT_METHOD_LABELS[row.submitMethod] : '–'}
                  </td>
                  <td className="px-3 py-2">{row.violationCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Tỷ lệ đúng từng câu" id="results-questions">
        <ol className={`${card} divide-y divide-border`}>
          {questions.map((question) => {
            const percent =
              question.correctRate === null ? null : Math.round(question.correctRate * 100);
            return (
              <li key={question.questionId} className="flex flex-col gap-1.5 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0">
                    <span className="text-subtle">Câu {question.position}. </span>
                    <span>{question.stem}</span>
                  </p>
                  <span className="shrink-0 font-semibold">
                    {percent === null ? '–' : `${percent}%`}
                  </span>
                </div>
                <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-primary" style={{ width: `${percent ?? 0}%` }} />
                </div>
                <p className="text-[13px] text-subtle">
                  {question.correct} bài đúng · {question.answered} bài trả lời ·{' '}
                  {num(question.points)} điểm
                </p>
              </li>
            );
          })}
        </ol>
      </Section>

      <Section title="Báo cáo vi phạm" id="results-violations">
        <div className={`${card} flex flex-col gap-2 px-4 py-3`}>
          {violations.byType.length === 0 ? (
            <p className="text-subtle">Không có vi phạm nào được tính.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {violations.byType.map(({ type, count }) => (
                <li key={type} className="flex justify-between gap-3">
                  <span>{VIOLATION_LABELS[type]}</span>
                  <span className="font-semibold">{count}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[13px] text-subtle">
            {violations.counted} vi phạm được tính · {violations.dismissed} vi phạm đã gỡ ·{' '}
            {violations.stopped} bài bị dừng
          </p>
        </div>
      </Section>
    </div>
  );
}

/** G9 `/gv/bao-cao` (US-50): the term chosen in the top bar, or one class of it. */
export function ReportPage() {
  usePageTitle('Báo cáo');
  const { term, terms } = useSelectedTerm();
  const words = useTerms();
  const [classId, setClassId] = useState('');
  const [classTerm, setClassTerm] = useState(term?.id);
  // A class belongs to one term: changing the term starts again from the whole term.
  if (classTerm !== term?.id) {
    setClassTerm(term?.id);
    setClassId('');
  }
  const classes = useQuery<ClassSummary[], ApiError>({
    queryKey: ['classes', term?.id],
    queryFn: ({ signal }) =>
      apiFetch<ClassSummary[]>(`/classes?termId=${encodeURIComponent(term!.id)}`, { signal }),
    enabled: term !== undefined,
  });
  const report = useQuery<TermReport, ApiError>({
    queryKey: ['report', term?.id, classId],
    queryFn: ({ signal }) =>
      apiFetch<TermReport>(
        `/reports?termId=${encodeURIComponent(term!.id)}${
          classId ? `&classId=${encodeURIComponent(classId)}` : ''
        }`,
        { signal },
      ),
    enabled: term !== undefined,
  });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Báo cáo</h1>
        <p className="mt-1 text-subtle">
          {term ? termLabel(term) : 'Chọn năm học và kì học ở thanh đầu trang.'}
        </p>
      </div>

      {term && (
        <div className="flex max-w-md flex-col gap-2">
          <SelectField label={words.class} value={classId} onChange={setClassId}>
            <option value="">Mọi lớp của kì</option>
            {classes.data?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.subject.code}
              </option>
            ))}
          </SelectField>
          {classes.isError && <LoadError what="danh sách lớp" query={classes} />}
        </div>
      )}

      {terms.isError ? (
        <LoadError what="danh sách kì học" query={terms} />
      ) : terms.isSuccess && !term ? (
        <p className={`${card} p-6 text-center text-subtle`}>Chưa có kì học nào.</p>
      ) : report.isError ? (
        <LoadError what="báo cáo" query={report} />
      ) : !report.data ? (
        <ListSkeleton />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat>{report.data.summary.sessions} ca thi</Stat>
            <Stat>{report.data.summary.submitted} bài đã nộp</Stat>
            <Stat>Trung bình {orDash(report.data.summary.average10)}</Stat>
            <Stat>{report.data.summary.violations} vi phạm</Stat>
          </div>
          {report.data.sessions.length === 0 ? (
            <p className={`${card} p-6 text-center text-subtle`}>
              Chưa có ca thi nào trong phạm vi này
            </p>
          ) : (
            <ul className={`${card} divide-y divide-border`}>
              {report.data.sessions.map((item) => (
                <li key={item.id}>
                  <Link
                    to={`/gv/ca-thi/${item.id}/ket-qua`}
                    className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium text-primary">{item.title}</span>
                      <span className="block text-[13px] text-subtle">
                        {item.classroom.name} · {formatSchoolTime(item.openAt)} ·{' '}
                        {STATE_LABELS[item.state]}
                      </span>
                    </span>
                    <span className="text-[13px] text-subtle">
                      Nộp {item.summary.submitted}/{item.summary.members} · Trung bình{' '}
                      {orDash(item.summary.average10)} · {item.violations} vi phạm
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
