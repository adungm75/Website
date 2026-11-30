import type { AttemptResult, AttemptViolations, LearnerAnswer, MyResult } from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { EvidencePhoto } from '@/components/EvidencePhoto';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { apiFetch, type ApiError } from '@/lib/api';
import { useTerms } from '@/lib/school-config';
import { formatSchoolTime } from '@/lib/school-time';
import { lower } from '@/lib/terms';
import { usePageTitle } from '@/lib/use-page-title';
import { KIND_LABELS, kindOf } from '../questions/editor-model';
import { QuestionView } from '../questions/QuestionView';
import { rightAnswerText } from './answer-text';

/** `4,75` */
const decimal = (value: number) => String(value).replace('.', ',');

const LEVEL_TEXT: Record<AttemptResult['level'], string> = {
  khong: 'Ca thi này không cho xem lại kết quả.',
  chi_diem: 'Bạn xem được điểm của bài.',
  bai_lam: 'Bạn xem được điểm và bài làm của mình.',
  bai_lam_va_dap_an: 'Bạn xem được điểm, bài làm và đáp án đúng.',
};

/** What is shown now, and what comes later and when, in one sentence that fits the case. */
function visibilityText(result: AttemptResult): string {
  if (!result.moreAt) return LEVEL_TEXT[result.level];
  const at = formatSchoolTime(result.moreAt);
  switch (result.level) {
    case 'khong':
      return `Chưa xem được kết quả. Điểm, bài làm và đáp án đúng sẽ mở lúc ${at}.`;
    case 'chi_diem':
      return `Bạn xem được điểm của bài. Bài làm và đáp án đúng sẽ mở lúc ${at}.`;
    default:
      // Without K the answers wait for the end, which can come earlier once nobody works.
      return `Bạn xem được điểm và bài làm của mình. Đáp án đúng hiện khi ca thi kết thúc (muộn nhất lúc ${at}).`;
  }
}

function Score({ result }: { result: AttemptResult }) {
  if (result.score === null || result.maxScore === null) return null;
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-2 rounded-xl border border-border bg-surface p-4">
      <div>
        <p className="text-[13px] text-subtle">Điểm</p>
        <p className="text-3xl font-bold tabular-nums">
          {decimal(result.score)}
          <span className="text-lg font-medium text-subtle"> / {decimal(result.maxScore)}</span>
        </p>
      </div>
      {result.scale10 !== null && (
        <div>
          <p className="text-[13px] text-subtle">Thang 10</p>
          <p className="text-2xl font-semibold tabular-nums">{decimal(result.scale10)}</p>
        </div>
      )}
    </div>
  );
}

function Work({ result }: { result: AttemptResult }) {
  if (!result.questions) return null;
  const scoresHidden = result.questions.some((question) => question.score === null);
  return (
    <>
      {scoresHidden && (
        <p className="text-[13px] text-subtle">
          Điểm từng câu hiện khi cả ca thi kết thúc, để mọi người cùng biết kết quả một lúc.
        </p>
      )}
      <ol className="flex flex-col gap-3">
        {result.questions.map((question, index) => (
          <li
            key={question.id}
            className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
          >
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">Câu {index + 1}</span>
              <span className="rounded-full border border-chip-border bg-chip px-2 py-0.5 text-xs text-chip-foreground">
                {
                  KIND_LABELS[
                    kindOf({ type: question.type, ...(question.content as { mode?: string }) })
                  ]
                }
              </span>
              <span className="ml-auto font-medium tabular-nums">
                {question.score === null
                  ? `${decimal(question.points)} điểm`
                  : `${decimal(question.score)} / ${decimal(question.points)} điểm`}
              </span>
            </p>
            {/* The learner's own answer, as it was given; nothing can be changed here. */}
            <fieldset disabled aria-label={`Bài làm câu ${index + 1}`}>
              <QuestionView
                question={{ type: question.type, content: question.content as never }}
                answer={(question.response ?? undefined) as LearnerAnswer | undefined}
                onAnswer={() => undefined}
              />
            </fieldset>
            {question.response === null && (
              <p className="text-[13px] text-subtle">Bạn chưa làm câu này.</p>
            )}
            {question.answerKey && (
              <div className="rounded-lg border border-success/30 bg-success-soft p-3">
                <p className="text-[13px] font-medium">Đáp án đúng</p>
                <ul className="mt-1 list-inside list-disc">
                  {rightAnswerText(question.content, question.answerKey).map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

/**
 * The violations counted against the attempt, each with its photo when one was taken (US-39
 * criterion 2). Nothing is shown for an attempt without any.
 */
function Violations({ attemptId }: { attemptId: string }) {
  const terms = useTerms();
  const list = useQuery<AttemptViolations, ApiError>({
    queryKey: ['attempt-violations', attemptId],
    queryFn: ({ signal }) =>
      apiFetch<AttemptViolations>(`/attempts/${attemptId}/violations`, { signal }),
  });
  if (list.isPending) return null;
  if (list.isError) return <LoadError what="danh sách vi phạm" query={list} />;
  if (list.data.violations.length === 0) return null;
  return (
    <section
      aria-labelledby="result-violations"
      className="rounded-xl border border-border bg-surface p-4"
    >
      <h2 id="result-violations" className="font-semibold">
        Vi phạm được tính
      </h2>
      <ul className="mt-2 flex flex-col divide-y divide-border">
        {list.data.violations.map((violation) => (
          <li key={violation.id} className="flex flex-col gap-2 py-2">
            <p>
              <span className="tabular-nums text-subtle">{formatSchoolTime(violation.at)}</span> ·{' '}
              {violation.reason}
            </p>
            {violation.hasEvidence && <EvidencePhoto violationId={violation.id} />}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[13px] text-subtle">
        Chỉ bạn và {lower(terms.teacher)} của lớp xem được ảnh bằng chứng.
      </p>
    </section>
  );
}

/** H5 `/ket-qua/:attemptId`: as much as the session lets the learner see now (US-30). */
export function ResultPage() {
  const id = String(useParams().attemptId);
  const result = useQuery<AttemptResult, ApiError>({
    queryKey: ['result', id],
    queryFn: ({ signal }) => apiFetch<AttemptResult>(`/attempts/${id}/result`, { signal }),
  });
  usePageTitle(result.data?.title ?? 'Kết quả và xem lại');

  if (!result.isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Kết quả và xem lại</h1>
        {result.isError ? <LoadError what="kết quả" query={result} /> : <ListSkeleton />}
      </div>
    );
  }
  const view = result.data;
  return (
    <div className="flex flex-col gap-4">
      <Link
        to="/ket-qua"
        className="inline-flex min-h-11 items-center self-start text-primary-strong hover:underline"
      >
        ← Kết quả
      </Link>
      <div>
        <h1 className="text-xl font-semibold">{view.title}</h1>
        <p className="mt-1 text-subtle">
          {view.classroomName} · {view.status === 'bi_dung' ? 'Bị dừng' : 'Nộp'} lúc{' '}
          {formatSchoolTime(view.submittedAt)}
        </p>
      </div>
      <Alert tone="info">{visibilityText(view)}</Alert>
      <Score result={view} />
      <Violations attemptId={id} />
      <Work result={view} />
    </div>
  );
}

/** H5 `/ket-qua`: the learner's submitted attempts. */
export function ResultsPage() {
  usePageTitle('Kết quả');
  const list = useQuery<MyResult[], ApiError>({
    queryKey: ['results'],
    queryFn: ({ signal }) => apiFetch<MyResult[]>('/me/results', { signal }),
  });
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Kết quả</h1>
      {list.isError ? (
        <LoadError what="kết quả" query={list} />
      ) : !list.isSuccess ? (
        <ListSkeleton />
      ) : list.data.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="font-medium">Chưa có bài nào đã nộp</p>
          <Button asChild variant="outline" className="mt-3">
            <Link to="/lich-thi">Xem lịch thi</Link>
          </Button>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {list.data.map((item) => (
            <li key={item.attemptId}>
              <Link
                to={`/ket-qua/${item.attemptId}`}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted"
              >
                <span className="min-w-0">
                  <span className="block font-medium text-primary-strong">{item.title}</span>
                  <span className="text-[13px] text-subtle">
                    {item.classroomName} · {formatSchoolTime(item.submittedAt)}
                  </span>
                </span>
                <span className="font-semibold tabular-nums">
                  {item.score !== null && item.maxScore !== null
                    ? `${decimal(item.score)} / ${decimal(item.maxScore)}`
                    : 'Chưa xem được điểm'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
