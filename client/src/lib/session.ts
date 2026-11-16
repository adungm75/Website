import type { Me, Role } from '@app/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch } from './api';

export const ME_QUERY_KEY = ['me'] as const;

/** The signed-in user, or `null` when there is no session. Other failures are thrown. */
export async function fetchMe(signal?: AbortSignal): Promise<Me | null> {
  try {
    return await apiFetch<Me>('/me', { signal });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/**
 * Who is signed in. `data` is `undefined` while loading, `null` when signed out.
 * Every screen shares this one query, so signing in or out updates the whole app.
 */
export function useMe() {
  return useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: ({ signal }) => fetchMe(signal),
    staleTime: 60_000,
    retry: false,
  });
}

/** The signed-in user; only for components rendered under the `RequireAuth` guard. */
export function useCurrentUser(): Me {
  const { data } = useMe();
  if (!data) throw new Error('useCurrentUser needs a signed-in user (render under RequireAuth).');
  return data;
}

/** Re-reads the session after sign-in, sign-out or a profile change. */
export function useRefreshMe() {
  const queryClient = useQueryClient();
  return () => queryClient.fetchQuery({ queryKey: ME_QUERY_KEY, queryFn: () => fetchMe() });
}

/** The first screen of each role (section 10.3). */
export function homePathFor(role: Role): string {
  if (role === 'quan_tri') return '/qt/nguoi-dung';
  if (role === 'nguoi_day') return '/gv';
  return '/lich-thi';
}

/** True for a path inside this app; `//host` and `/\host` would leave for another site. */
export function isLocalPath(path: string | null): path is string {
  return path !== null && /^\/(?![/\\])/.test(path);
}

/**
 * Where to go after signing in: the page the visitor was sent away from, if it is a path of
 * this app, otherwise the start page of the role.
 */
export function destinationAfterSignIn(next: string | null, role: Role): string {
  return isLocalPath(next) ? next : homePathFor(role);
}
