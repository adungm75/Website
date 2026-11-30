import type { EvidenceLink } from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { apiFetch, type ApiError } from '@/lib/api';

/** A link works 10 minutes; a fresh one is asked for well before. */
const LINK_STALE_MS = 8 * 60_000;

/**
 * The photo of a violation (US-39), for the learner it shows or a teacher of the class. The
 * link is asked for when shown and works 10 minutes. `waitForUpload`: the photo was taken a
 * moment ago and may still be on its way, so "no photo" is asked again for a few seconds.
 */
export function EvidencePhoto({
  violationId,
  waitForUpload = false,
  className,
}: {
  violationId: string;
  waitForUpload?: boolean;
  className?: string;
}) {
  const link = useQuery<EvidenceLink, ApiError>({
    queryKey: ['evidence', violationId],
    queryFn: ({ signal }) =>
      apiFetch<EvidenceLink>(`/evidence/${encodeURIComponent(violationId)}`, { signal }),
    staleTime: LINK_STALE_MS,
    retry: (count, error) =>
      error.status === 404 ? waitForUpload && count < 8 : error.status === 0 && count < 2,
    retryDelay: 1500,
  });
  const box = cn('h-[120px] w-40 rounded-lg', className);
  // The image itself failed (an expired link from the cache, a missing file): a fresh link once,
  // then the learner or teacher may try again.
  const [broken, setBroken] = useState<'no' | 'refreshing' | 'yes'>('no');
  const tryAgain = () => {
    setBroken('no');
    void link.refetch();
  };

  if (link.isPending) {
    return (
      <div
        role="status"
        aria-label="Đang tải ảnh bằng chứng"
        className={cn(box, 'animate-pulse bg-muted')}
      />
    );
  }
  if (link.isError && link.error.status === 404) {
    return <p className="text-[13px] text-subtle">Không có ảnh bằng chứng.</p>;
  }
  if (link.isError || broken === 'yes') {
    return (
      <span className="flex flex-wrap items-center gap-2 text-[13px] text-subtle">
        Không tải được ảnh bằng chứng.
        <Button variant="outline" className="min-h-11" onClick={tryAgain}>
          Thử lại
        </Button>
      </span>
    );
  }
  return (
    <img
      src={link.data.url}
      alt="Ảnh bằng chứng của vi phạm"
      className={cn(box, 'border border-border object-cover')}
      onLoad={() => setBroken('no')}
      onError={() => {
        if (broken === 'no') {
          setBroken('refreshing');
          void link.refetch();
        } else setBroken('yes');
      }}
    />
  );
}
