import { CalendarDays, CircleUser, ClipboardCheck, Users, type LucideIcon } from 'lucide-react';
import { NavLink, Outlet } from 'react-router';
import { ThemeToggle } from '@/components/ThemeToggle';
import { NotificationBell } from '@/components/NotificationBell';
import { SystemName } from './SystemName';

const TABS: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/lich-thi', label: 'Lịch thi', icon: CalendarDays },
  { to: '/lop', label: 'Lớp', icon: Users },
  { to: '/ket-qua', label: 'Kết quả', icon: ClipboardCheck },
  { to: '/tai-khoan', label: 'Tài khoản', icon: CircleUser },
];

/**
 * Shell of the learner screens (docs/ui.md, section 10.3). The same four links are a tab bar
 * fixed to the bottom on phones and a horizontal bar in the header on wide screens.
 */
export function LearnerLayout() {
  return (
    <div className="min-h-dvh pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <header className="sticky top-0 z-10 border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 lg:gap-6">
          <SystemName to="/lich-thi" />
          <div className="ml-auto flex items-center gap-1 md:order-last">
            <ThemeToggle />
            <NotificationBell />
          </div>
          <nav
            aria-label="Điều hướng chính"
            className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:static md:border-0 md:pb-0"
          >
            <ul className="grid grid-cols-4 md:flex md:gap-1">
              {TABS.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs text-subtle hover:text-foreground aria-[current=page]:font-medium aria-[current=page]:text-primary md:min-h-11 md:flex-row md:gap-2 md:rounded-md md:px-3 md:text-sm md:hover:bg-muted md:aria-[current=page]:bg-primary-soft md:aria-[current=page]:text-primary-strong"
                  >
                    <Icon aria-hidden="true" className="size-5 shrink-0" />
                    {label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl p-4 md:p-6">
        <Outlet />
      </main>
    </div>
  );
}
