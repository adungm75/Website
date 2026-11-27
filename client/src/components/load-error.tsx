import type { UseQueryResult } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import type { ApiError } from '@/lib/api';

/** The error state of a list or page: what failed, why, and a retry (docs/ui.md, 4 states). */
export function LoadError({
  what,
  query,
}: {
  /** Ends the sentence "Không tải được …", for example "danh sách lớp". */
  what: string;
  query: Pick<UseQueryResult<unknown, ApiError>, 'error' | 'refetch'>;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <p className="font-medium">
        {query.error?.isNetworkError ? 'Không kết nối được tới máy chủ' : `Không tải được ${what}`}
      </p>
      <p className="text-subtle">{query.error?.message}</p>
      {/* Asking again does not change a refusal or a missing page. */}
      {query.error?.status !== 403 && query.error?.status !== 404 && (
        <Button variant="outline" onClick={() => void query.refetch()}>
          Thử lại
        </Button>
      )}
    </div>
  );
}

/** The loading state of a list: grey rows where the items will be. */
export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <ul aria-busy="true" aria-label="Đang tải danh sách" className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, row) => (
        <li key={row} className="h-14 animate-pulse rounded-lg bg-muted" />
      ))}
    </ul>
  );
}
