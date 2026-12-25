import type { AiSessionSummary } from '@app/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import { SquarePen } from 'lucide-react';
import { ListSkeleton } from '@/components/load-error';
import { Button } from '@/components/ui/button';
import type { ApiError } from '@/lib/api';

/** Earlier conversations, the latest first; beside the chat, or in a drawer on narrow screens. */
export function History({
  sessions,
  current,
  disabled,
  onOpen,
}: {
  sessions: UseQueryResult<AiSessionSummary[], ApiError>;
  current: string | null;
  disabled: boolean;
  /** `null` starts a new conversation. */
  onOpen: (id: string | null) => void;
}) {
  return (
    <nav aria-label="Lịch sử trò chuyện" className="flex min-h-0 flex-1 flex-col gap-3 p-3">
      <Button
        variant="outline"
        disabled={disabled}
        onClick={() => onOpen(null)}
        className="justify-start"
      >
        <SquarePen aria-hidden="true" />
        Cuộc trò chuyện mới
      </Button>
      {sessions.isError ? (
        <div className="px-2 text-sm">
          <p>Không tải được danh sách cuộc trò chuyện.</p>
          <Button variant="link" className="px-0" onClick={() => void sessions.refetch()}>
            Thử lại
          </Button>
        </div>
      ) : !sessions.isSuccess ? (
        <ListSkeleton rows={3} />
      ) : sessions.data.length === 0 ? (
        <p className="px-2 text-[13px] text-subtle">Các cuộc trò chuyện sẽ được lưu ở đây.</p>
      ) : (
        <ul className="flex min-h-0 flex-col gap-0.5 overflow-y-auto">
          {sessions.data.map((session) => (
            <li key={session.id}>
              <button
                type="button"
                disabled={disabled}
                aria-current={session.id === current ? 'true' : undefined}
                title={session.title}
                onClick={() => onOpen(session.id)}
                className="block min-h-11 w-full truncate rounded-md px-3 text-left hover:bg-muted disabled:opacity-60 aria-[current=true]:bg-primary-soft aria-[current=true]:font-medium aria-[current=true]:text-primary-strong"
              >
                {session.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}
