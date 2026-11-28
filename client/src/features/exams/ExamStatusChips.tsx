import type { ExamSummary } from '@app/shared';

const chip = 'rounded-full border px-2 py-0.5 text-xs font-medium';

/** Draft or ready, and whether a session has fixed the questions. */
export function ExamStatusChips({ exam }: { exam: Pick<ExamSummary, 'status' | 'locked'> }) {
  return (
    <>
      {exam.status === 'san_sang' ? (
        <span className={`${chip} border-primary/30 bg-primary-soft text-primary-strong`}>
          Sẵn sàng
        </span>
      ) : (
        <span className={`${chip} border-chip-border bg-chip text-chip-foreground`}>Nháp</span>
      )}
      {exam.locked && (
        <span className={`${chip} border-border-strong bg-surface text-subtle`}>
          Đã có ca thi bắt đầu
        </span>
      )}
    </>
  );
}
