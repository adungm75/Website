import { PARENT_RELATIONSHIPS, parentAgreeSchema, type ParentLink } from '@app/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { apiFetch, type ApiError } from '@/lib/api';
import { formatSchoolTime } from '@/lib/school-time';
import { usePageTitle } from '@/lib/use-page-title';
import { ConsentText } from './ConsentText';

type Field = 'name' | 'relationship';

/**
 * `/dong-y/:token` (US-41 criterion 2): a parent reads what their child agreed to and agrees,
 * signed out. The token goes to the server in the body of the request, not in its URL.
 */
export function ParentConsentPage() {
  usePageTitle('Xác nhận của phụ huynh');
  const token = String(useParams().token);
  const link = useQuery<ParentLink, ApiError>({
    queryKey: ['parent-link', token],
    queryFn: ({ signal }) =>
      apiFetch<ParentLink>('/parent-consent/view', { method: 'POST', body: { token }, signal }),
    retry: false,
  });
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const agree = useMutation<ParentLink, ApiError, { name: string; relationship: string }>({
    mutationFn: (input) =>
      apiFetch<ParentLink>('/parent-consent/agree', { method: 'POST', body: { token, ...input } }),
    onSuccess: () => void link.refetch(),
    // Agreed in another tab, or the link was replaced: the page shows where things stand.
    onError: (error) => {
      if (error.status === 409 || error.status === 410) void link.refetch();
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parentAgreeSchema.safeParse({ token, name, relationship });
    if (!parsed.success) {
      const next: Partial<Record<Field, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if ((field === 'name' || field === 'relationship') && !next[field]) {
          next[field] = issue.message;
        }
      }
      setErrors(next);
      return;
    }
    setErrors({});
    agree.mutate({ name: parsed.data.name, relationship: parsed.data.relationship });
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
      <h1 className="text-xl font-semibold">Xác nhận của phụ huynh</h1>
      {link.isPending ? (
        <ListSkeleton />
      ) : link.isError ? (
        <LoadError what="liên kết" query={link} />
      ) : link.data.state === 'het_han' ? (
        <Alert tone="info">
          Liên kết này đã hết hạn hoặc không còn dùng được. Hãy nhờ học sinh gửi lại thư từ trang
          chuẩn bị vào thi hoặc trang Tài khoản.
        </Alert>
      ) : link.data.state === 'dong_y' ? (
        <Alert tone="success">
          Cảm ơn phụ huynh. Đồng ý cho {link.data.learnerName} đã được ghi nhận; camera được bật từ
          ca thi tiếp theo. Có thể đóng trang này.
        </Alert>
      ) : (
        <>
          <p>
            <strong>{link.data.learnerName}</strong> sắp làm bài thi trực tuyến có giám sát. Vì học
            sinh dưới 16 tuổi, camera chỉ được bật khi có đồng ý của phụ huynh. Dưới đây là nội dung
            học sinh đã đọc và đồng ý.
          </p>
          <section className="rounded-xl border border-border bg-surface p-4">
            <ConsentText />
          </section>
          <form
            noValidate
            onSubmit={onSubmit}
            className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
          >
            <TextField
              label="Họ và tên phụ huynh"
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={errors.name}
            />
            <fieldset
              className="flex flex-col gap-1"
              aria-describedby={errors.relationship ? 'relationship-error' : undefined}
            >
              <legend className="font-medium">Quan hệ với học sinh</legend>
              {PARENT_RELATIONSHIPS.map((option) => (
                <label key={option} className="flex min-h-11 items-center gap-2">
                  <input
                    type="radio"
                    name="relationship"
                    value={option}
                    checked={relationship === option}
                    onChange={() => setRelationship(option)}
                    className="size-5"
                  />
                  {option}
                </label>
              ))}
              {errors.relationship && (
                <p id="relationship-error" className="text-[13px] text-danger-foreground">
                  {errors.relationship}
                </p>
              )}
            </fieldset>
            {agree.isError && <Alert tone="danger">{agree.error.message}</Alert>}
            <Button type="submit" className="self-start" disabled={agree.isPending}>
              Tôi đồng ý
            </Button>
            {link.data.expiresAt && (
              <p className="text-[13px] text-subtle">
                Liên kết dùng được tới {formatSchoolTime(link.data.expiresAt)}. Nếu không đồng ý,
                chỉ cần đóng trang: học sinh vẫn làm bài được, camera tắt.
              </p>
            )}
          </form>
        </>
      )}
    </div>
  );
}
