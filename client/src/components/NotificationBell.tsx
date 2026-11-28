import {
  NOTIFICATION_EVENT,
  notificationSchema,
  type NotificationList,
  type NotificationView,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { apiFetch, type ApiError } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';
import { formatSchoolTime } from '@/lib/school-time';

const KEY = ['notifications'];

/**
 * The bell of the top bar (section 8.13): a dot while something is unread; new notifications
 * arrive over Socket.IO without reloading the page (US-24).
 */
export function NotificationBell() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const list = useQuery<NotificationList, ApiError>({
    queryKey: KEY,
    queryFn: ({ signal }) => apiFetch<NotificationList>('/notifications', { signal }),
  });
  useRealtimeEvent(NOTIFICATION_EVENT, (payload) => {
    const parsed = notificationSchema.safeParse(payload);
    if (!parsed.success) return;
    const current = queryClient.getQueryData<NotificationList>(KEY);
    // Not loaded yet: the first load may have run before this one was stored.
    if (!current) return void queryClient.invalidateQueries({ queryKey: KEY });
    if (current.items.some((item) => item.id === parsed.data.id)) return;
    queryClient.setQueryData<NotificationList>(KEY, {
      items: [parsed.data, ...current.items],
      unread: current.unread + 1,
    });
  });
  // Connected again after a network loss or a server restart: fetch what was missed.
  useRealtimeEvent('connect', () => void queryClient.invalidateQueries({ queryKey: KEY }));
  const markRead = useMutation({
    mutationFn: (ids?: string[]) =>
      apiFetch('/notifications/read', { method: 'POST', body: ids ? { ids } : {} }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });

  const unread = list.data?.unread ?? 0;
  const openItem = (item: NotificationView) => {
    if (!item.read) markRead.mutate([item.id]);
    setOpen(false);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative shrink-0"
          aria-label={unread > 0 ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'}
        >
          <Bell aria-hidden="true" className="size-5" />
          {unread > 0 && (
            <span
              aria-hidden="true"
              data-testid="unread-dot"
              className="absolute right-2.5 top-2.5 size-2 rounded-full bg-primary"
            />
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={4}
          aria-label="Thông báo"
          className="z-50 flex max-h-[70dvh] w-[min(22rem,calc(100vw-2rem))] flex-col rounded-xl border border-border bg-surface shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
            <p className="font-semibold">Thông báo</p>
            {unread > 0 && (
              <Button variant="ghost" onClick={() => markRead.mutate(undefined)}>
                Đánh dấu đã đọc hết
              </Button>
            )}
          </div>
          {markRead.isError && (
            <p role="alert" className="px-4 pt-2 text-[13px] text-danger-foreground">
              {markRead.error.message}
            </p>
          )}
          {list.isError ? (
            <div role="alert" className="flex flex-col items-start gap-2 p-4">
              <p className="text-subtle">
                {list.error.isNetworkError
                  ? 'Mất kết nối, thông báo sẽ cập nhật khi có mạng lại.'
                  : list.error.message}
              </p>
              <Button variant="outline" onClick={() => void list.refetch()}>
                Thử lại
              </Button>
            </div>
          ) : !list.isSuccess ? (
            <p className="p-4 text-subtle">Đang tải…</p>
          ) : list.data.items.length === 0 ? (
            <p className="p-4 text-subtle">Chưa có thông báo nào.</p>
          ) : (
            <ul className="divide-y divide-border overflow-y-auto">
              {list.data.items.map((item) => {
                const content = (
                  <>
                    <p className="flex items-start gap-2">
                      {!item.read && (
                        <span className="mt-2 size-2 shrink-0 rounded-full bg-primary">
                          <span className="sr-only">Chưa đọc: </span>
                        </span>
                      )}
                      <span className={item.read ? '' : 'font-medium'}>{item.title}</span>
                    </p>
                    <p className="text-[13px] text-subtle">{item.body}</p>
                    <p className="text-xs text-subtle">{formatSchoolTime(item.createdAt)}</p>
                  </>
                );
                return (
                  <li key={item.id}>
                    {item.link ? (
                      <Link
                        to={item.link}
                        onClick={() => openItem(item)}
                        className="block px-4 py-3 hover:bg-muted"
                      >
                        {content}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openItem(item)}
                        className="block w-full px-4 py-3 text-left hover:bg-muted"
                      >
                        {content}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
