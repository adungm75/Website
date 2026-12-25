import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { apiFetch, type ApiError } from '@/lib/api';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { ConfirmDialog } from './ui/confirm-dialog';

/** A button that deletes one thing for good, once the dialog has said what goes with it. */
export function DeleteAction({
  path,
  label,
  name,
  description,
  onDeleted,
}: {
  /** Sent as `DELETE /api<path>`. */
  path: string;
  label: string;
  name: string;
  description: ReactNode;
  /** Runs before the lists are read again, for a page that must be left first. */
  onDeleted?: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const remove = useMutation<unknown, ApiError>({
    mutationFn: () => apiFetch(path, { method: 'DELETE' }),
    onSuccess: async () => {
      await onDeleted?.();
      // A class or an exam takes sessions, results and reports with it.
      void queryClient.invalidateQueries();
    },
    onSettled: () => setOpen(false),
  });
  return (
    <div className="flex flex-col gap-2">
      <Button variant="outline" onClick={() => setOpen(true)} aria-label={`${label} ${name}`}>
        <Trash2 aria-hidden="true" />
        {label}
      </Button>
      {remove.isError && <Alert tone="danger">{remove.error.message}</Alert>}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`${label} “${name}”?`}
        description={description}
        confirmLabel={label}
        onConfirm={() => remove.mutate()}
        busy={remove.isPending}
      />
    </div>
  );
}
