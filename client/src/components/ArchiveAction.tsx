import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { apiFetch } from '@/lib/api';
import { ConfirmDialog } from './ui/confirm-dialog';
import { Button } from './ui/button';
import { Alert } from './ui/alert';

export function ArchiveAction({
  resource,
  row,
  name,
  detail = false,
  closed = false,
}: {
  resource: 'classes' | 'exams';
  row: { id: string; archived?: boolean; used?: boolean };
  name: string;
  detail?: boolean;
  closed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const action = row.archived ? 'restore' : row.used || closed ? 'archive' : 'delete';
  const label =
    action === 'restore'
      ? 'Khôi phục'
      : action === 'archive'
        ? 'Lưu trữ'
        : resource === 'classes'
          ? 'Xóa lớp'
          : 'Xóa đề';
  const change = useMutation({
    mutationFn: () =>
      action === 'delete'
        ? apiFetch('/' + resource + '/' + row.id, { method: 'DELETE' })
        : apiFetch('/' + resource + '/' + row.id + '/' + action, { method: 'POST' }),
    onSuccess: async () => {
      setOpen(false);
      if (detail) await navigate('/gv/lop', { replace: true });
      await cache.invalidateQueries({ queryKey: [resource] });
    },
  });
  return (
    <div>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {change.isError && <Alert tone="danger">{change.error.message}</Alert>}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={label + ' “' + name + '”?'}
        description={
          action === 'restore'
            ? 'Mục này sẽ trở lại danh sách chính.'
            : action === 'archive'
              ? 'Bạn có thể khôi phục sau. Lịch sử thi được giữ nguyên.'
              : resource === 'classes'
                ? 'Lớp và danh sách thành viên sẽ bị xóa vĩnh viễn. Tài khoản người học được giữ nguyên.'
                : 'Đề sẽ bị xóa vĩnh viễn. Các câu hỏi vẫn còn trong ngân hàng.'
        }
        confirmLabel={label}
        onConfirm={() => change.mutate()}
        busy={change.isPending}
      />
    </div>
  );
}
