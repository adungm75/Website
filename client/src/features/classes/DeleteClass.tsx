import type { ClassSummary } from '@app/shared';
import { DeleteAction } from '@/components/DeleteAction';
import { useMe } from '@/lib/session';

/** Administrators delete any class; its teacher only one without sessions, in an open term. */
export function DeleteClass({
  row,
  termOpen,
  onDeleted,
}: {
  row: ClassSummary;
  termOpen: boolean;
  onDeleted?: () => void | Promise<void>;
}) {
  const admin = useMe().data?.role === 'quan_tri';
  if (!admin && (row.used || !termOpen)) return null;
  return (
    <DeleteAction
      path={`/classes/${row.id}`}
      label="Xóa lớp"
      name={row.name}
      description={
        row.used
          ? 'Mọi ca thi của lớp cùng bài làm, điểm và ảnh vi phạm sẽ bị xóa vĩnh viễn, kể cả ca đang diễn ra. Tài khoản người học và đề thi được giữ nguyên. Không hoàn tác được.'
          : 'Lớp và danh sách thành viên sẽ bị xóa vĩnh viễn. Tài khoản người học được giữ nguyên.'
      }
      {...(onDeleted && { onDeleted })}
    />
  );
}
