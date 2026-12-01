import { lazy, Suspense, type ComponentType, type ReactElement } from 'react';
import type { RouteObject } from 'react-router';
import { AccountPage } from '@/features/auth/AccountPage';
import { CompleteProfilePage } from '@/features/auth/CompleteProfilePage';
import { DevSignInPage } from '@/features/auth/DevSignInPage';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { SignInPage } from '@/features/auth/SignInPage';
import { SignUpPage } from '@/features/auth/SignUpPage';
import { GuestOnly, RequireAuth, RoleShell } from './guards';
import { ExamLayout } from './layouts/ExamLayout';
import { LearnerLayout } from './layouts/LearnerLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { StaffLayout } from './layouts/StaffLayout';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { RouteErrorPage } from './pages/RouteErrorPage';
import { SCREENS, type ScreenArea, type ScreenDef } from './screens';
import { ListSkeleton } from '@/components/load-error';

/**
 * A screen loaded on first use: each feature is its own chunk, so the first page (signing in,
 * the exam page on a phone) does not wait for the code of every other screen.
 */
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(() =>
    load().then((module): { default: ComponentType } => ({ default: module[name] })),
  );
}

const AcademicPage = page(() => import('@/features/admin/AcademicPage'), 'AcademicPage');
const UsersPage = page(() => import('@/features/admin/UsersPage'), 'UsersPage');
const AttemptPage = page(() => import('@/features/attempt/AttemptPage'), 'AttemptPage');
const PreparePage = page(() => import('@/features/attempt/PreparePage'), 'PreparePage');
const ClassDetailPage = page(() => import('@/features/classes/ClassDetailPage'), 'ClassDetailPage');
const ClassesPage = page(() => import('@/features/classes/ClassesPage'), 'ClassesPage');
const MyClassesPage = page(() => import('@/features/classes/MyClassesPage'), 'MyClassesPage');
const ExamEditorPage = page(() => import('@/features/exams/ExamEditorPage'), 'ExamEditorPage');
const ExamsPage = page(() => import('@/features/exams/ExamsPage'), 'ExamsPage');
const QuestionsPage = page(() => import('@/features/questions/QuestionsPage'), 'QuestionsPage');
const AssistantPage = page(() => import('@/features/assistant/AssistantPage'), 'AssistantPage');
const DraftPage = page(() => import('@/features/imports/DraftPage'), 'DraftPage');
const ImportPage = page(() => import('@/features/imports/ImportPage'), 'ImportPage');
const ParentConsentPage = page(
  () => import('@/features/consent/ParentConsentPage'),
  'ParentConsentPage',
);
const OverviewPage = page(() => import('@/features/overview/OverviewPage'), 'OverviewPage');
const ReportPage = page(() => import('@/features/reports/ReportPages'), 'ReportPage');
const SessionResultsPage = page(
  () => import('@/features/reports/ReportPages'),
  'SessionResultsPage',
);
const ResultPage = page(() => import('@/features/results/ResultPages'), 'ResultPage');
const ResultsPage = page(() => import('@/features/results/ResultPages'), 'ResultsPage');
const SchedulePage = page(() => import('@/features/schedule/SchedulePage'), 'SchedulePage');
const EditSessionPage = page(
  () => import('@/features/sessions/SessionFormPage'),
  'EditSessionPage',
);
const NewSessionPage = page(() => import('@/features/sessions/SessionFormPage'), 'NewSessionPage');
const MonitorPage = page(() => import('@/features/monitor/MonitorPage'), 'MonitorPage');
const SessionsPage = page(() => import('@/features/sessions/SessionsPage'), 'SessionsPage');
const SystemPage = page(() => import('@/features/system/SystemPage'), 'SystemPage');

/** Attached to every screen route; layouts read it (for example for the breadcrumb). */
export interface RouteHandle {
  screen: ScreenDef;
}

/** Screens that exist; every other entry of the screen table is still a titled placeholder. */
const PAGES: Record<string, ReactElement> = {
  '/dang-nhap': <SignInPage />,
  '/dang-ky': <SignUpPage />,
  '/quen-mat-khau': <ForgotPasswordPage />,
  '/hoan-tat-ho-so': <CompleteProfilePage />,
  '/tai-khoan': <AccountPage />,
  '/qt/nguoi-dung': <UsersPage />,
  '/qt/hoc-vu': <AcademicPage />,
  '/qt/he-thong': <SystemPage />,
  '/gv': <OverviewPage />,
  '/gv/lop': <ClassesPage />,
  '/gv/lop/:id': <ClassDetailPage />,
  '/lop': <MyClassesPage />,
  '/lich-thi': <SchedulePage />,
  '/ca-thi/:id/chuan-bi': <PreparePage />,
  '/lam-bai/:attemptId': <AttemptPage />,
  '/ket-qua': <ResultsPage />,
  '/ket-qua/:attemptId': <ResultPage />,
  '/dong-y/:token': <ParentConsentPage />,
  '/gv/cau-hoi': <QuestionsPage />,
  '/gv/nhap-de': <ImportPage />,
  '/gv/nhap-de/:draftId': <DraftPage />,
  '/gv/tro-ly-ai': <AssistantPage />,
  '/gv/de-thi': <ExamsPage />,
  '/gv/de-thi/:id': <ExamEditorPage />,
  '/gv/ca-thi': <SessionsPage />,
  '/gv/ca-thi/moi': <NewSessionPage />,
  '/gv/ca-thi/:id/sua': <EditSessionPage />,
  '/gv/ca-thi/:id/giam-sat': <MonitorPage />,
  '/gv/ca-thi/:id/ket-qua': <SessionResultsPage />,
  '/gv/bao-cao': <ReportPage />,
};

function screenRoutes(area: ScreenArea): RouteObject[] {
  return SCREENS.filter((screen) => screen.area === area).map((screen) => ({
    path: screen.path,
    element: PAGES[screen.path] ? (
      <Suspense fallback={<ListSkeleton />}>{PAGES[screen.path]}</Suspense>
    ) : (
      <PlaceholderPage screen={screen} />
    ),
    handle: { screen } satisfies RouteHandle,
  }));
}

/**
 * The route table. Who may open what follows the screen areas (see `screens.ts`).
 * `dev` adds the quick sign-in page for the seeded accounts; a production build has no such
 * route (section 13).
 */
export function createRoutes({ dev }: { dev: boolean }): RouteObject[] {
  return [
    {
      errorElement: <RouteErrorPage />,
      children: [
        { path: '/', element: <HomePage /> },
        {
          element: <GuestOnly />,
          children: [{ element: <PublicLayout />, children: screenRoutes('guest') }],
        },
        {
          element: <PublicLayout />,
          children: [
            ...screenRoutes('public'),
            ...(dev ? [{ path: '/dev/dang-nhap-nhanh', element: <DevSignInPage /> }] : []),
          ],
        },
        {
          element: <RequireAuth />,
          children: [
            { element: <PublicLayout />, children: screenRoutes('onboarding') },
            { element: <RoleShell />, children: screenRoutes('account') },
          ],
        },
        {
          element: <RequireAuth roles={['nguoi_hoc']} />,
          children: [
            { element: <LearnerLayout />, children: screenRoutes('learner') },
            { element: <ExamLayout />, children: screenRoutes('exam') },
          ],
        },
        {
          element: <RequireAuth roles={['nguoi_day', 'quan_tri']} />,
          children: [{ element: <StaffLayout />, children: screenRoutes('teacher') }],
        },
        {
          element: <RequireAuth roles={['quan_tri']} />,
          children: [{ element: <StaffLayout />, children: screenRoutes('admin') }],
        },
        { path: '*', element: <NotFoundPage /> },
      ],
    },
  ];
}

export const routes = createRoutes({ dev: import.meta.env.DEV });
