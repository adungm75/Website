import { parentRequestSchema, type ConsentStatus } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { apiFetch, type ApiError } from '@/lib/api';
import { formatSchoolTime } from '@/lib/school-time';
import { CONSENT_KEY } from './consent-api';

/**
 * US-41 criterion 1: a learner under 16 sends a parent the link to agree. Shows where things
 * stand (no request, a link waiting until…, agreed by…), and sends again (a new link replaces
 * the old one). Until a parent agrees, the camera stays off; the exam still goes on.
 */
export function ParentRequest() {
  const queryClient = useQueryClient();
  const status = useQuery<ConsentStatus, ApiError>({
    queryKey: CONSENT_KEY,
    queryFn: ({ signal }) => apiFetch<ConsentStatus>('/me/consent', { signal }),
  });
  const [email, setEmail] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);
  const send = useMutation<ConsentStatus, ApiError, string>({
    mutationFn: (to) =>
      apiFetch<ConsentStatus>('/me/consent/parent', { method: 'POST', body: { email: to } }),
    onSuccess: (next) => {
      queryClient.setQueryData(CONSENT_KEY, next);
      setEmail('');
    },
  });

  if (status.isPending) return <ListSkeleton />;
  if (status.isError) return <LoadError what="trạng thái đồng ý của phụ huynh" query={status} />;
  const { parent } = status.data;
  if (parent.state === 'khong_can') return null;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parentRequestSchema.safeParse({ email });
    if (!parsed.success) {
      setInvalid(parsed.error.issues[0]?.message ?? 'Email của phụ huynh không hợp lệ.');
      return;
    }
    setInvalid(null);
    send.mutate(parsed.data.email);
  };

  return (
    <div className="flex flex-col gap-3">
      <p role="status">
        {parent.state === 'dong_y' && parent.grantedAt
          ? `Phụ huynh ${parent.granterName ?? ''} đã đồng ý lúc ${formatSchoolTime(parent.grantedAt)}.`
          : parent.state === 'cho' && parent.expiresAt
            ? `Đã gửi thư tới ${parent.email ?? 'phụ huynh'}. Liên kết dùng được tới ${formatSchoolTime(parent.expiresAt)}.`
            : 'Bạn dưới 16 tuổi nên cần thêm đồng ý của phụ huynh. Chưa có thì camera tắt, bạn vẫn làm bài được.'}
      </p>
      {parent.state !== 'dong_y' && (
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-2">
          <TextField
            label="Email của phụ huynh"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={invalid ?? undefined}
          />
          {send.isError && <Alert tone="danger">{send.error.message}</Alert>}
          <Button type="submit" className="self-start" disabled={send.isPending}>
            {parent.state === 'cho' ? 'Gửi lại thư' : 'Gửi thư cho phụ huynh'}
          </Button>
        </form>
      )}
    </div>
  );
}
