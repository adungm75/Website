import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { SchoolConfigProvider } from '@/lib/SchoolConfigProvider';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1 } },
});

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <SchoolConfigProvider>{children}</SchoolConfigProvider>
    </QueryClientProvider>
  );
}
