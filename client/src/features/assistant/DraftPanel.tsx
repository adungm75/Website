import type { AiUsage, DraftDetail, GeneratedDraft } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { TextLink } from '@/components/ui/text-link';
import { DraftEditor } from '@/features/imports/DraftPage';
import { apiFetch, type ApiError } from '@/lib/api';

/** The draft the assistant wrote, with "Tạo lại câu này" on each card (US-47). */
export function DraftPanel({
  draftId,
  topic,
  sessionId,
  onUsage,
}: {
  draftId: string;
  topic: string;
  sessionId: string | null;
  onUsage: (usage: AiUsage) => void;
}) {
  const queryClient = useQueryClient();
  const draft = useQuery<DraftDetail, ApiError>({
    queryKey: ['draft', draftId],
    queryFn: ({ signal }) => apiFetch<DraftDetail>(`/drafts/${draftId}`, { signal }),
  });
  const regenerate = useMutation<GeneratedDraft, ApiError, number>({
    mutationFn: (index) =>
      apiFetch<GeneratedDraft>(`/ai/drafts/${draftId}/regenerate`, {
        method: 'POST',
        body: { index, ...(topic && { topic }), ...(sessionId && { sessionId }) },
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(['draft', draftId], result.draft);
      onUsage(result.usage);
    },
  });
  if (draft.isPending) return <ListSkeleton rows={4} />;
  // A failed refresh keeps showing the draft already there.
  if (!draft.data) return <LoadError what="bản nháp" query={draft} />;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-muted-foreground">
        Mọi thay đổi trên thẻ được lưu ngay vào bản nháp.{' '}
        <TextLink to={`/gv/nhap-de/${draftId}`}>Mở bản nháp ở trang Nhập đề</TextLink>
      </p>
      {regenerate.isError && <Alert tone="danger">{regenerate.error.message}</Alert>}
      <DraftEditor
        draft={draft.data}
        onRegenerate={(index) => regenerate.mutate(index)}
        regenerating={regenerate.isPending ? (regenerate.variables ?? null) : null}
        busy={regenerate.isPending}
      />
    </div>
  );
}
