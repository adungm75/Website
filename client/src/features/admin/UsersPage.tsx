import type { AdminUser, AdminUserList, ChangeRoleInput, Role } from '@app/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { DeleteAction } from '@/components/DeleteAction';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { ApiError, apiFetch } from '@/lib/api';
import { useTerms } from '@/lib/school-config';
import { lower, roleLabel, type Terms } from '@/lib/terms';
import { usePageTitle } from '@/lib/use-page-title';

const PAGE_SIZE = 20;

interface Filter {
  q: string;
  role: Role | '';
  page: number;
}

function listUsers(filter: Filter, signal: AbortSignal): Promise<AdminUserList> {
  const query = new URLSearchParams({ page: String(filter.page), pageSize: String(PAGE_SIZE) });
  if (filter.q) query.set('q', filter.q);
  if (filter.role) query.set('role', filter.role);
  return apiFetch<AdminUserList>(`/admin/users?${query}`, { signal });
}

function RoleChip({ role, terms }: { role: Role; terms: Terms }) {
  const tone =
    role === 'nguoi_hoc'
      ? 'border-chip-border bg-chip text-chip-foreground'
      : 'border-primary/30 bg-primary-soft text-primary-strong';
  return (
    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${tone}`}>
      {roleLabel(role, terms)}
    </span>
  );
}

function UserRow({
  user,
  terms,
  onChangeRole,
}: {
  user: AdminUser;
  terms: Terms;
  onChangeRole: (user: AdminUser) => void;
}) {
  const facts = [user.email, user.phoneNumber, user.code, user.homeClass].filter(Boolean);
  const teacher = lower(terms.teacher);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{user.name}</span>
          <RoleChip role={user.role} terms={terms} />
        </p>
        <p className="text-[13px] break-all text-subtle">{facts.join(' · ') || '—'}</p>
      </div>
      {/* Administrators come from ADMIN_EMAIL or the seed: nothing to change here. */}
      {user.role !== 'quan_tri' && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => onChangeRole(user)}>
            {user.role === 'nguoi_hoc' ? `Cấp quyền ${teacher}` : `Thu quyền ${teacher}`}
          </Button>
          <DeleteAction
            path={`/admin/users/${user.id}`}
            label="Xóa"
            name={user.name}
            description="Tài khoản cùng bài làm, điểm và ảnh vi phạm của chính người này sẽ bị xóa vĩnh viễn. Lớp, câu hỏi, đề và ca thi người này đã tạo được chuyển cho bạn. Không hoàn tác được."
          />
        </div>
      )}
    </li>
  );
}

/** Q1: every account, with granting and withdrawing the teacher role. */
export function UsersPage() {
  usePageTitle('Người dùng');
  const terms = useTerms();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>({ q: '', role: '', page: 1 });
  const [pending, setPending] = useState<AdminUser | null>(null);

  const users = useQuery({
    queryKey: ['admin', 'users', filter],
    queryFn: ({ signal }) => listUsers(filter, signal),
    placeholderData: keepPreviousData,
  });

  const changeRole = useMutation({
    mutationFn: ({ user, role }: { user: AdminUser; role: ChangeRoleInput['role'] }) =>
      apiFetch<AdminUser>(`/admin/users/${user.id}/role`, { method: 'PATCH', body: { role } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'users'] }),
    onSettled: () => setPending(null),
  });

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setFilter((current) => ({ ...current, q: search.trim(), page: 1 }));
  }

  const teacher = lower(terms.teacher);
  const granting = pending?.role === 'nguoi_hoc';
  const pageCount = users.data ? Math.max(1, Math.ceil(users.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Người dùng</h1>
        <p className="mt-1 text-subtle">
          Tài khoản mới luôn là {lower(terms.learner)}. Cấp quyền {teacher} để một người tạo được
          lớp, đề và ca thi.
        </p>
      </div>

      <form onSubmit={onSearch} role="search" className="flex flex-wrap gap-2">
        <label htmlFor="user-search" className="sr-only">
          Tìm theo tên, email, số điện thoại hoặc mã
        </label>
        <Input
          id="user-search"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Tìm theo tên, email, số điện thoại hoặc mã"
          className="min-w-0 flex-1 basis-56"
        />
        <label htmlFor="user-role" className="sr-only">
          Vai trò
        </label>
        <select
          id="user-role"
          value={filter.role}
          onChange={(event) =>
            setFilter((current) => ({ ...current, role: event.target.value as Role | '', page: 1 }))
          }
          className="h-11 rounded-md border border-border-strong bg-surface px-3 text-base"
        >
          <option value="">Mọi vai trò</option>
          {(['nguoi_hoc', 'nguoi_day', 'quan_tri'] as const).map((role) => (
            <option key={role} value={role}>
              {roleLabel(role, terms)}
            </option>
          ))}
        </select>
        <Button type="submit" variant="outline">
          <Search aria-hidden="true" />
          Tìm
        </Button>
      </form>

      {changeRole.isError && <Alert tone="danger">{changeRole.error.message}</Alert>}

      {users.isPending ? (
        <ul aria-busy="true" aria-label="Đang tải danh sách" className="flex flex-col gap-2">
          {[0, 1, 2, 3].map((row) => (
            <li key={row} className="h-16 animate-pulse rounded-lg bg-muted" />
          ))}
        </ul>
      ) : users.isError ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-xl border border-border bg-surface p-4"
        >
          <p className="font-medium">
            {users.error instanceof ApiError && users.error.isNetworkError
              ? 'Không kết nối được tới máy chủ'
              : 'Không tải được danh sách tài khoản'}
          </p>
          <p className="text-subtle">{users.error.message}</p>
          <Button variant="outline" onClick={() => void users.refetch()}>
            Thử lại
          </Button>
        </div>
      ) : users.data.items.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="font-medium">Không tìm thấy tài khoản nào</p>
          <p className="mt-1 text-subtle">Hãy thử từ khóa khác hoặc bỏ lọc theo vai trò.</p>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {users.data.items.map((user) => (
              <UserRow key={user.id} user={user} terms={terms} onChangeRole={setPending} />
            ))}
          </ul>
          <nav
            aria-label="Phân trang"
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <p className="text-subtle">
              {users.data.total} tài khoản · Trang {users.data.page}/{pageCount}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={filter.page <= 1}
                onClick={() => setFilter((current) => ({ ...current, page: current.page - 1 }))}
              >
                Trước
              </Button>
              <Button
                variant="outline"
                disabled={filter.page >= pageCount}
                onClick={() => setFilter((current) => ({ ...current, page: current.page + 1 }))}
              >
                Sau
              </Button>
            </div>
          </nav>
        </>
      )}

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={granting ? `Cấp quyền ${teacher}?` : `Thu quyền ${teacher}?`}
        description={
          granting ? (
            <>
              <strong>{pending?.name}</strong> sẽ tạo được lớp, câu hỏi, đề và ca thi. Thao tác này
              được ghi vào nhật ký.
            </>
          ) : (
            <>
              <strong>{pending?.name}</strong> sẽ trở lại là {lower(terms.learner)} và không còn vào
              được các trang của {teacher}. Thao tác này được ghi vào nhật ký.
            </>
          )
        }
        confirmLabel={granting ? 'Cấp quyền' : 'Thu quyền'}
        busy={changeRole.isPending}
        onConfirm={() =>
          pending &&
          changeRole.mutate({ user: pending, role: granting ? 'nguoi_day' : 'nguoi_hoc' })
        }
      />
    </div>
  );
}
