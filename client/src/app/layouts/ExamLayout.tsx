import { Outlet } from 'react-router';

/**
 * Exam mode (docs/ui.md, section 10.1): no navigation at all. Only the exam page itself
 * decides what is on screen: the question, the timer, the save state and the warning count.
 */
export function ExamLayout() {
  return (
    <main className="mx-auto min-h-dvh max-w-[1280px] p-4">
      <Outlet />
    </main>
  );
}
