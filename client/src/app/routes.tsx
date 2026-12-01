import type { ReactElement } from 'react';
import type { RouteObject } from 'react-router';
import { AcademicPage } from '@/features/admin/AcademicPage';
import { UsersPage } from '@/features/admin/UsersPage';
import { AccountPage } from '@/features/auth/AccountPage';
import { CompleteProfilePage } from '@/features/auth/CompleteProfilePage';
import { DevSignInPage } from '@/features/auth/DevSignInPage';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { SignInPage } from '@/features/auth/SignInPage';
import { SignUpPage } from '@/features/auth/SignUpPage';
import { AttemptPage } from '@/features/attempt/AttemptPage';
import { PreparePage } from '@/features/attempt/PreparePage';
import { ClassDetailPage } from '@/features/classes/ClassDetailPage';
import { ClassesPage } from '@/features/classes/ClassesPage';
import { MyClassesPage } from '@/features/classes/MyClassesPage';
import { ExamEditorPage } from '@/features/exams/ExamEditorPage';
import { ExamsPage } from '@/features/exams/ExamsPage';
import { QuestionsPage } from '@/features/questions/QuestionsPage';
import { AssistantPage } from '@/features/assistant/AssistantPage';
import { DraftPage } from '@/features/imports/DraftPage';
import { ImportPage } from '@/features/imports/ImportPage';
import { ParentConsentPage } from '@/features/consent/ParentConsentPage';
import { OverviewPage } from '@/features/overview/OverviewPage';
import { ReportPage, SessionResultsPage } from '@/features/reports/ReportPages';
import { ResultPage, ResultsPage } from '@/features/results/ResultPages';
import { SchedulePage } from '@/features/schedule/SchedulePage';
import { EditSessionPage, NewSessionPage } from '@/features/sessions/SessionFormPage';
import { MonitorPage } from '@/features/monitor/MonitorPage';
import { SessionsPage } from '@/features/sessions/SessionsPage';
import { SystemPage } from '@/features/system/SystemPage';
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
    element: PAGES[screen.path] ?? <PlaceholderPage screen={screen} />,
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
