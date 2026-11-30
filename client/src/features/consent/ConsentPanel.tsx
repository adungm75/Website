import type { ConsentStatus } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { apiFetch, type ApiError } from '@/lib/api';
import { formatSchoolTime } from '@/lib/school-time';
import { agreeToProctoring, CONSENT_KEY } from './consent-api';
import { ConsentText } from './ConsentText';
import { ParentRequest } from './ParentRequest';

/**
 * C2 (US-40 criterion 3): where the learner stands on proctoring, the text they agree to, and
 * the way to withdraw (the camera is off from the next exam) or agree again.
 */
export function ConsentPanel() {
  const queryClient = useQueryClient();
  const status = useQuery<ConsentStatus, ApiError>({
    queryKey: CONSENT_KEY,
    queryFn: ({ signal }) => apiFetch<ConsentStatus>('/me/consent', { signal }),
  });
  const [confirming, setConfirming] = useState(false);
  const done = (next: ConsentStatus) => {
    queryClient.setQueryData(CONSENT_KEY, next);
    // What H3 shows depends on it.
    void queryClient.invalidateQueries({ queryKey: ['prepare'] });
  };
  const agree = useMutation<ConsentStatus, ApiError>({
    mutationFn: agreeToProctoring,
    onSuccess: done,
  });
  const withdraw = useMutation<ConsentStatus, ApiError>({
    mutationFn: () => apiFetch<ConsentStatus>('/me/consent/withdraw', { method: 'POST', body: {} }),
    onSuccess: (next) => {
      setConfirming(false);
      done(next);
    },
  });

  if (status.isPending) return <ListSkeleton />;
  if (status.isError) return <LoadError what="trạng thái đồng ý" query={status} />;
  const { state, grantedAt, withdrawnAt } = status.data;
  const error = agree.error ?? withdraw.error;

  return (
    <>
      <p role="status">
        {state === 'dong_y' && grantedAt
          ? `Bạn đã đồng ý lúc ${formatSchoolTime(grantedAt)}.`
          : state === 'da_rut' && withdrawnAt
            ? `Bạn đã rút lại đồng ý lúc ${formatSchoolTime(withdrawnAt)}. Từ ca thi sau, camera sẽ tắt; trình duyệt vẫn được giám sát.`
            : 'Bạn chưa đồng ý. Trước ca thi có giám sát đầu tiên, bạn sẽ được hỏi.'}
      </p>
      <details className="rounded-lg border border-border p-3" open={state === 'chua'}>
        <summary className="min-h-11 cursor-pointer content-center font-medium">
          Nội dung đồng ý
        </summary>
        <div className="mt-2">
          <ConsentText />
        </div>
      </details>
      {state === 'dong_y' && <ParentRequest />}
      {error && <Alert tone="danger">{error.message}</Alert>}
      <div className="flex flex-wrap gap-2">
        {state === 'dong_y' ? (
          <Button variant="outline" onClick={() => setConfirming(true)}>
            Rút lại đồng ý
          </Button>
        ) : (
          <Button disabled={agree.isPending} onClick={() => agree.mutate()}>
            {state === 'da_rut' ? 'Đồng ý lại' : 'Tôi đồng ý'}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Rút lại đồng ý giám sát?"
        description="Từ ca thi sau, camera sẽ tắt và không có ảnh bằng chứng; trình duyệt vẫn được giám sát. Ca thi đang làm (nếu có) giữ nguyên."
        confirmLabel="Rút lại"
        busy={withdraw.isPending}
        onConfirm={() => withdraw.mutate()}
      />
    </>
  );
}
