import { RotateCw } from 'lucide-react';
import { useLocation } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { termLabel, useSelectedTerm } from '@/lib/selected-term';

const SELECT_CLASS =
  'h-11 w-full min-w-0 truncate rounded-md border border-border-strong bg-surface px-2 text-sm sm:w-56 disabled:opacity-60';

/** The term picker of the staff top bar: "Học kì 1 · 2026–2027" (docs/ui.md, section 10.3). */
export function TermPicker() {
  const { terms, term, select } = useSelectedTerm();

  if (terms.isPending) {
    return (
      <div aria-hidden="true" className="h-11 w-full animate-pulse rounded-md bg-muted sm:w-56" />
    );
  }
  if (terms.isError) {
    return (
      <Button
        variant="outline"
        aria-label="Không tải được kì học, thử lại"
        title={terms.error.message}
        onClick={() => void terms.refetch()}
      >
        <RotateCw aria-hidden="true" />
        Kì học
      </Button>
    );
  }
  return (
    <select
      aria-label="Kì học"
      value={term?.id ?? ''}
      disabled={terms.data.length === 0}
      onChange={(event) => select(event.target.value)}
      className={SELECT_CLASS}
    >
      {terms.data.length === 0 && <option value="">Chưa có kì học</option>}
      {terms.data.map((item) => (
        <option key={item.id} value={item.id}>
          {termLabel(item)}
          {item.status === 'da_ket_thuc' ? ' (đã kết thúc)' : ''}
        </option>
      ))}
    </select>
  );
}

/** Shown above every staff page while a finished term is selected (US-13). */
export function ClosedTermNotice() {
  const { term } = useSelectedTerm();
  const { pathname } = useLocation();
  // Only the teacher pages add classes and sessions; the administrator pages edit terms.
  if (term?.status !== 'da_ket_thuc' || !pathname.startsWith('/gv')) return null;
  return (
    <Alert tone="info" className="mb-4">
      {termLabel(term)} đã kết thúc: chỉ xem được dữ liệu, không tạo lớp hay giao bài mới.
    </Alert>
  );
}
