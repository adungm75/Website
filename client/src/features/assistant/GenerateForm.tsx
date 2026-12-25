import { MAX_AI_QUESTIONS, SHEET_KINDS, type SheetKind, type Subject } from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { useId, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { apiFetch, type ApiError } from '@/lib/api';
import type { Request } from './request';

const KIND_NAMES: Record<SheetKind, string> = {
  mot_dap_an: 'Một đáp án',
  nhieu_dap_an: 'Nhiều đáp án',
  keo_tha_dien: 'Kéo thả – điền chỗ trống',
  keo_tha_sap_xep: 'Kéo thả – sắp xếp',
  noi_cap: 'Nối cặp',
};

const selectClass = 'h-11 rounded-md border border-border-strong bg-surface px-3 text-base';

export function GenerateForm({
  request,
  onChange,
  onSubmit,
  pending,
  error,
}: {
  request: Request;
  onChange: (request: Request) => void;
  onSubmit: () => void;
  pending: boolean;
  error: string | null;
}) {
  const id = useId();
  const subjects = useQuery<Subject[], ApiError>({
    queryKey: ['subjects'],
    queryFn: ({ signal }) => apiFetch<Subject[]>('/subjects', { signal }),
  });
  const set = (change: Partial<Request>) => onChange({ ...request, ...change });
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }
  return (
    <form aria-label="Soạn bộ đề" onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-subject`} className="font-medium">
          Môn học
        </label>
        <select
          id={`${id}-subject`}
          value={request.subjectId}
          onChange={(event) => set({ subjectId: event.target.value })}
          disabled={!subjects.isSuccess}
          className={selectClass}
        >
          <option value="">
            {subjects.isPending
              ? 'Đang tải môn học…'
              : subjects.isError
                ? 'Không tải được môn học'
                : 'Chọn môn học'}
          </option>
          {subjects.data?.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.code} · {subject.name}
            </option>
          ))}
        </select>
      </div>
      <TextField
        label="Chủ đề"
        value={request.topic}
        onChange={(event) => set({ topic: event.target.value })}
        maxLength={500}
        placeholder="Kiểm thử phần mềm"
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Số câu"
          type="number"
          min={1}
          max={MAX_AI_QUESTIONS}
          value={Number.isNaN(request.count) ? '' : request.count}
          onChange={(event) => set({ count: event.target.valueAsNumber })}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-difficulty`} className="font-medium">
            Độ khó
          </label>
          <select
            id={`${id}-difficulty`}
            value={request.difficulty}
            onChange={(event) => set({ difficulty: event.target.value as Request['difficulty'] })}
            className={selectClass}
          >
            <option value="">Trộn các mức</option>
            <option value="de">Dễ</option>
            <option value="trung_binh">Trung bình</option>
            <option value="kho">Khó</option>
          </select>
        </div>
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-medium">Loại câu</legend>
        {SHEET_KINDS.map((kind) => (
          <label key={kind} className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={request.kinds.includes(kind)}
              onChange={(event) =>
                set({
                  kinds: event.target.checked
                    ? [...request.kinds, kind]
                    : request.kinds.filter((item) => item !== kind),
                })
              }
              className="size-5 accent-primary"
            />
            {KIND_NAMES[kind]}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-material`} className="font-medium">
          Tài liệu (không bắt buộc)
        </label>
        <textarea
          id={`${id}-material`}
          value={request.material}
          onChange={(event) => set({ material: event.target.value })}
          rows={4}
          placeholder="Dán đoạn giáo trình để trợ lý chỉ soạn câu hỏi từ nội dung này."
          className="rounded-md border border-border-strong bg-surface p-3 text-sm"
        />
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      <div>
        <Button type="submit" disabled={pending}>
          Bắt đầu soạn
        </Button>
      </div>
    </form>
  );
}
