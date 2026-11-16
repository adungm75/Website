import type { RouteObject } from 'react-router';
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

function screenRoutes(area: ScreenArea): RouteObject[] {
  return SCREENS.filter((screen) => screen.area === area).map((screen) => ({
    path: screen.path,
    element: <PlaceholderPage screen={screen} />,
    handle: { screen } satisfies RouteHandle,
  }));
}

export const routes: RouteObject[] = [
  {
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/', element: <HomePage /> },
      { element: <PublicLayout />, children: screenRoutes('public') },
      { element: <LearnerLayout />, children: screenRoutes('learner') },
      { element: <ExamLayout />, children: screenRoutes('exam') },
      // Until sign-in exists the staff role follows the URL area; it will come from the session.
      { element: <StaffLayout role="nguoi_day" />, children: screenRoutes('teacher') },
      { element: <StaffLayout role="quan_tri" />, children: screenRoutes('admin') },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
