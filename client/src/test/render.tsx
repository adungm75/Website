import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/app/routes';
import { SchoolConfigProvider } from '@/lib/SchoolConfigProvider';

/**
 * Renders the real route table at `path`, with the same providers as the app but a fresh
 * query cache and no retries. Use `mockApi()` first to decide who is signed in.
 */
export function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <SchoolConfigProvider>
        <RouterProvider router={router} />
      </SchoolConfigProvider>
    </QueryClientProvider>,
  );
  return { router, queryClient };
}
