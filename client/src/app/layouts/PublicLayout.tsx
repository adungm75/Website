import { Outlet } from 'react-router';
import { SystemName } from './SystemName';

/** Shell of the signed-out screens: sign-in, sign-up, password reset, parent consent. */
export function PublicLayout() {
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-8 sm:py-12">
      <SystemName className="text-xl" />
      <main className="mt-6 w-full max-w-md rounded-xl border border-border bg-surface p-6">
        <Outlet />
      </main>
    </div>
  );
}
