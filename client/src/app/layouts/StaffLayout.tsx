import type { Role } from '@app/shared';
import {
  CalendarClock,
  ChartColumn,
  CircleUser,
  FileText,
  House,
  LibraryBig,
  Menu,
  MessageCircle,
  School,
  Settings,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';

import { SelectedTermProvider } from '@/lib/SelectedTermProvider';
import { useMe } from '@/lib/session';
import { Breadcrumbs } from './Breadcrumbs';
import { SystemName } from './SystemName';
import { NotificationBell } from '@/components/NotificationBell';
import { ClosedTermNotice, TermPicker } from './TermPicker';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Only active on the exact path (the area root would otherwise match everything). */
  end?: boolean;
}

const TEACHER_NAV: NavItem[] = [
  { to: '/gv', label: 'Trang chủ', icon: House, end: true },
  { to: '/gv/lop', label: 'Lớp học', icon: Users },
  { to: '/gv/cau-hoi', label: 'Ngân hàng câu hỏi', icon: LibraryBig },
  { to: '/gv/tro-ly-ai', label: 'Trợ lý AI', icon: MessageCircle },
  { to: '/gv/de-thi', label: 'Đề thi', icon: FileText },
  { to: '/gv/ca-thi', label: 'Ca thi', icon: CalendarClock },
  { to: '/gv/bao-cao', label: 'Báo cáo', icon: ChartColumn },
];

const ADMIN_NAV: NavItem[] = [
  { to: '/qt/nguoi-dung', label: 'Người dùng', icon: UserCog },
  { to: '/qt/hoc-vu', label: 'Học vụ', icon: School },
  { to: '/qt/he-thong', label: 'Hệ thống', icon: Settings },
];

function StaffNav({ role, onNavigate }: { role: Role | undefined; onNavigate?: () => void }) {
  const items = role === 'quan_tri' ? [...TEACHER_NAV, ...ADMIN_NAV] : TEACHER_NAV;
  return (
    <nav aria-label="Điều hướng chính">
      <ul className="flex flex-col gap-1">
        {items.map(({ to, label, icon: Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              onClick={onNavigate}
              className="flex min-h-11 items-center gap-3 rounded-md px-3 text-subtle hover:bg-muted hover:text-foreground aria-[current=page]:bg-primary-soft aria-[current=page]:font-medium aria-[current=page]:text-primary-strong"
            >
              <Icon aria-hidden="true" className="size-5 shrink-0" />
              {label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Shell of the teacher and administrator screens (docs/ui.md, section 10.3): a sidebar on wide
 * screens, a drawer on narrow ones, and a top bar with the breadcrumb and the account button.
 * Administrators see their three extra entries on every staff screen.
 */
export function StaffLayout() {
  const role = useMe().data?.role;
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <SelectedTermProvider>
      <div className="min-h-dvh md:grid md:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="hidden border-r border-border bg-surface md:block">
          <div className="sticky top-0 flex max-h-dvh flex-col gap-2 overflow-y-auto p-3">
            <SystemName to={role === 'quan_tri' ? '/qt/nguoi-dung' : '/gv'} className="px-3 py-2" />
            <StaffNav role={role} />
          </div>
        </aside>

        <div className="flex min-h-dvh min-w-0 flex-col">
          <header className="sticky top-0 z-10 flex h-14 items-center sm:gap-2 border-b border-border bg-surface px-2 md:px-6">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="md:hidden"
                  aria-label="Mở menu điều hướng"
                >
                  <Menu aria-hidden="true" className="size-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-64 gap-0">
                <SheetHeader>
                  <SheetTitle className="text-base font-bold text-primary">
                    <SystemName to={role === 'quan_tri' ? '/qt/nguoi-dung' : '/gv'} />
                  </SheetTitle>
                  <SheetDescription className="sr-only">Menu điều hướng</SheetDescription>
                </SheetHeader>
                <div className="overflow-y-auto px-3">
                  <StaffNav role={role} onNavigate={() => setMenuOpen(false)} />
                </div>
              </SheetContent>
            </Sheet>

            <Breadcrumbs />

            <div className="ml-auto min-w-0 flex-1 sm:flex-none">
              <TermPicker />
            </div>
            <ThemeToggle />
            <NotificationBell />
            <Button asChild variant="ghost" size="icon" className="shrink-0">
              <Link to="/tai-khoan" aria-label="Tài khoản">
                <CircleUser aria-hidden="true" className="size-5" />
              </Link>
            </Button>
          </header>

          {/* The assistant fills the screen, edge to edge. */}
          <main className="flex-1 p-4 has-[[data-full-page]]:p-0 md:p-6 md:has-[[data-full-page]]:p-0">
            <ClosedTermNotice />
            <Outlet />
          </main>
        </div>
      </div>
    </SelectedTermProvider>
  );
}
