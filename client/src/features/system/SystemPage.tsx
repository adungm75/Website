import {
  AI_PROVIDER_LABELS,
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITY_LABELS,
  CAMERA_MODES,
  cameraThresholdsSchema,
  type CameraThresholds,
  VIOLATION_LABELS,
  VIOLATION_TYPES,
  type AiSettingsInput,
  type AiSettingsView,
  type AuditPage,
  type ProctoringDefaults,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select-field';
import { TextField } from '@/components/ui/text-field';
import { apiFetch, type ApiError } from '@/lib/api';
import { fromWallTime, formatSchoolTime } from '@/lib/school-time';
import { usePageTitle } from '@/lib/use-page-title';

const CAMERA_LABELS: Record<ProctoringDefaults['camera'], string> = {
  tat: 'Tắt',
  tuy_chon: 'Tùy chọn',
  bat_buoc_may_tinh: 'Bắt buộc trên máy tính',
};

function Section({ title, id, children }: { title: string; id: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2">
      <input
        type="checkbox"
        className="size-5 accent-[var(--color-primary)]"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

/** Q3 `/qt/he-thong` (US-51): proctoring defaults, the AI provider and quota, the audit log. */
export function SystemPage() {
  usePageTitle('Hệ thống');
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold">Hệ thống</h1>
        <p className="mt-1 text-subtle">
          Thay đổi ở đây có hiệu lực cho ca thi tạo sau; ca thi đã tạo giữ cấu hình của nó. Mọi thay
          đổi được ghi vào nhật ký.
        </p>
      </div>
      <ProctoringSection />
      <AiSection />
      <AuditSection />
    </div>
  );
}

function ProctoringSection() {
  const query = useQuery<ProctoringDefaults, ApiError>({
    queryKey: ['admin', 'proctoring-defaults'],
    queryFn: ({ signal }) => apiFetch<ProctoringDefaults>('/admin/proctoring-defaults', { signal }),
  });
  return (
    <Section title="Mặc định giám sát" id="system-proctoring">
      {query.isError ? (
        <LoadError what="mặc định giám sát" query={query} />
      ) : !query.data ? (
        <ListSkeleton rows={2} />
      ) : (
        <ProctoringForm initial={query.data} />
      )}
    </Section>
  );
}

function ProctoringForm({ initial }: { initial: ProctoringDefaults }) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState(initial);
  // Typed as text, checked against the shared schema before sending.
  const [thresholds, setThresholds] = useState({
    noFaceSeconds: String(initial.thresholds.noFaceSeconds),
    turnDegrees: String(initial.thresholds.turnDegrees),
  });
  const parsed = cameraThresholdsSchema.safeParse({
    noFaceSeconds: Number(thresholds.noFaceSeconds.trim() || NaN),
    turnDegrees: Number(thresholds.turnDegrees.trim() || NaN),
  });
  const thresholdErrors: Partial<Record<keyof CameraThresholds, string>> = parsed.success
    ? {}
    : Object.fromEntries(parsed.error.issues.map((issue) => [issue.path[0], issue.message]));
  const setThreshold = (field: keyof CameraThresholds, text: string) => {
    save.reset();
    setThresholds((before) => ({ ...before, [field]: text }));
  };
  const save = useMutation<ProctoringDefaults, ApiError>({
    mutationFn: () =>
      apiFetch<ProctoringDefaults>('/admin/proctoring-defaults', {
        method: 'PATCH',
        body: { ...values, thresholds: parsed.data },
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(['admin', 'proctoring-defaults'], data);
      return queryClient.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
    },
  });
  const set = (patch: Partial<ProctoringDefaults>) => {
    save.reset();
    setValues((before) => ({ ...before, ...patch }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (parsed.success) save.mutate();
  };

  return (
    <form aria-label="Mặc định giám sát" onSubmit={submit} className="flex flex-col gap-2">
      <Check
        label="Bật giám sát"
        checked={values.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      <div className="max-w-xs">
        <SelectField
          label="Camera"
          value={values.camera}
          onChange={(camera) => set({ camera: camera as ProctoringDefaults['camera'] })}
        >
          {CAMERA_MODES.map((mode) => (
            <option key={mode} value={mode}>
              {CAMERA_LABELS[mode]}
            </option>
          ))}
        </SelectField>
      </div>
      <Check
        label="Yêu cầu toàn màn hình trên mọi thiết bị"
        checked={values.fullscreen}
        onChange={(fullscreen) => set({ fullscreen })}
      />
      <fieldset className="grid max-w-md gap-3 sm:grid-cols-2">
        <legend className="mb-1 font-medium">Ngưỡng của camera</legend>
        <TextField
          label="Vắng mặt quá (giây)"
          inputMode="numeric"
          value={thresholds.noFaceSeconds}
          onChange={(event) => setThreshold('noFaceSeconds', event.target.value)}
          error={thresholdErrors.noFaceSeconds}
        />
        <TextField
          label="Quay đầu quá (độ)"
          inputMode="numeric"
          value={thresholds.turnDegrees}
          onChange={(event) => setThreshold('turnDegrees', event.target.value)}
          error={thresholdErrors.turnDegrees}
        />
      </fieldset>
      <fieldset className="flex flex-col">
        <legend className="font-medium">Loại vi phạm được tính</legend>
        {VIOLATION_TYPES.filter((t) => t !== '11').map((type) => (
          <Check
            key={type}
            label={`${type} · ${VIOLATION_LABELS[type]}`}
            checked={values.countedTypes.includes(type)}
            onChange={(on) =>
              set({
                countedTypes: on
                  ? [...values.countedTypes, type]
                  : values.countedTypes.filter((item) => item !== type),
              })
            }
          />
        ))}
      </fieldset>
      {save.isError && <Alert tone="danger">{save.error.message}</Alert>}
      {save.isSuccess && <Alert tone="success">Đã lưu mặc định giám sát.</Alert>}
      <div>
        <Button type="submit" disabled={save.isPending || !parsed.success}>
          Lưu mặc định giám sát
        </Button>
      </div>
    </form>
  );
}

function AiSection() {
  const query = useQuery<AiSettingsView, ApiError>({
    queryKey: ['admin', 'ai-settings'],
    queryFn: ({ signal }) => apiFetch<AiSettingsView>('/admin/ai-settings', { signal }),
  });
  return (
    <Section title="Trợ lý AI" id="system-ai">
      {query.isError ? (
        <LoadError what="cấu hình AI" query={query} />
      ) : !query.data ? (
        <ListSkeleton rows={1} />
      ) : (
        <AiForm initial={query.data} />
      )}
    </Section>
  );
}

function AiForm({ initial }: { initial: AiSettingsView }) {
  const queryClient = useQueryClient();
  const [provider, setProvider] = useState(initial.provider);
  const [limit, setLimit] = useState(String(initial.dailyLimit));
  const save = useMutation<AiSettingsView, ApiError, AiSettingsInput>({
    mutationFn: (body) => apiFetch<AiSettingsView>('/admin/ai-settings', { method: 'PATCH', body }),
    onSuccess: (data) => {
      queryClient.setQueryData(['admin', 'ai-settings'], data);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'audit-log'] }),
        queryClient.invalidateQueries({ queryKey: ['ai-usage'] }),
      ]);
    },
  });
  const limitError = /^\d+$/.test(limit.trim()) ? undefined : 'Hạn mức phải là số nguyên không âm.';
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!limitError) save.mutate({ provider, dailyLimit: Number(limit) });
  };

  return (
    <form aria-label="Trợ lý AI" onSubmit={submit} className="flex max-w-md flex-col gap-3">
      <SelectField
        label="Nhà cung cấp"
        value={provider}
        onChange={(value) => {
          save.reset();
          setProvider(value as AiSettingsView['provider']);
        }}
      >
        {initial.available.map((name) => (
          <option key={name} value={name}>
            {AI_PROVIDER_LABELS[name]}
          </option>
        ))}
      </SelectField>
      <p className="text-[13px] text-subtle">
        Chỉ hiện nhà cung cấp mà máy chủ đã có khóa API. Thêm khóa trong biến môi trường rồi khởi
        động lại máy chủ để có thêm lựa chọn.
      </p>
      <TextField
        label="Hạn mức mỗi người dạy (lượt mỗi ngày)"
        inputMode="numeric"
        value={limit}
        onChange={(event) => {
          save.reset();
          setLimit(event.target.value);
        }}
        error={limitError}
      />
      {save.isError && <Alert tone="danger">{save.error.message}</Alert>}
      {save.isSuccess && <Alert tone="success">Đã lưu cấu hình AI.</Alert>}
      <div>
        <Button type="submit" disabled={save.isPending || limitError !== undefined}>
          Lưu cấu hình AI
        </Button>
      </div>
    </form>
  );
}

interface AuditFilters {
  actor: string;
  action: string;
  from: string;
  to: string;
}

const NO_FILTERS: AuditFilters = { actor: '', action: '', from: '', to: '' };

/** The query string of the log: school days become instants, the whole of each day. */
function auditPath(filters: AuditFilters, page: number): string {
  const params = new URLSearchParams();
  if (filters.actor.trim()) params.set('actor', filters.actor.trim());
  if (filters.action) params.set('action', filters.action);
  const from = filters.from && fromWallTime(`${filters.from}T00:00`);
  const to = filters.to && fromWallTime(`${filters.to}T23:59`);
  if (from) params.set('from', from);
  if (to) params.set('to', new Date(Date.parse(to) + 59_999).toISOString());
  if (page > 1) params.set('page', String(page));
  const query = params.toString();
  return `/admin/audit-log${query ? `?${query}` : ''}`;
}

function AuditSection() {
  const [draft, setDraft] = useState(NO_FILTERS);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [page, setPage] = useState(1);
  const log = useQuery<AuditPage, ApiError>({
    queryKey: ['admin', 'audit-log', filters, page],
    queryFn: ({ signal }) => apiFetch<AuditPage>(auditPath(filters, page), { signal }),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setFilters(draft);
    setPage(1);
  };
  const pages = log.data ? Math.max(1, Math.ceil(log.data.total / log.data.pageSize)) : 1;

  return (
    <Section title="Nhật ký" id="system-audit">
      <form
        aria-label="Lọc nhật ký"
        onSubmit={submit}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <TextField
          label="Người thực hiện"
          placeholder="Tên hoặc email"
          value={draft.actor}
          onChange={(event) => setDraft({ ...draft, actor: event.target.value })}
        />
        <SelectField
          label="Hành động"
          value={draft.action}
          onChange={(action) => setDraft({ ...draft, action })}
        >
          <option value="">Mọi hành động</option>
          {Object.entries(AUDIT_ACTION_LABELS).map(([action, label]) => (
            <option key={action} value={action}>
              {label}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Từ ngày"
          type="date"
          value={draft.from}
          onChange={(event) => setDraft({ ...draft, from: event.target.value })}
        />
        <TextField
          label="Đến ngày"
          type="date"
          value={draft.to}
          onChange={(event) => setDraft({ ...draft, to: event.target.value })}
        />
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit">Lọc</Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setDraft(NO_FILTERS);
              setFilters(NO_FILTERS);
              setPage(1);
            }}
          >
            Bỏ lọc
          </Button>
        </div>
      </form>

      {log.isError ? (
        <LoadError what="nhật ký" query={log} />
      ) : !log.data ? (
        <ListSkeleton />
      ) : log.data.items.length === 0 ? (
        <p className="text-subtle">Không có dòng nhật ký nào khớp.</p>
      ) : (
        <>
          <p className="text-[13px] text-subtle">{log.data.total} dòng</p>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {log.data.items.map((item) => (
              <li key={item.id} className="flex flex-col gap-0.5 px-3 py-2">
                <p>
                  <span className="font-medium">
                    {AUDIT_ACTION_LABELS[item.action] ?? item.action}
                  </span>{' '}
                  <span className="text-subtle">
                    · {item.actor ? item.actor.name : 'Tài khoản đã xóa'}
                  </span>
                </p>
                <p className="text-[13px] text-subtle">
                  {formatSchoolTime(item.at)} · {AUDIT_ENTITY_LABELS[item.entity] ?? item.entity}
                </p>
                {item.details !== null && item.details !== undefined && (
                  <details className="text-[13px]">
                    <summary className="min-h-11 cursor-pointer py-2 text-primary">
                      Xem chi tiết
                    </summary>
                    <pre className="overflow-x-auto rounded-md bg-muted p-2 whitespace-pre-wrap">
                      {JSON.stringify(item.details, null, 2)}
                    </pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((value) => value - 1)}
              >
                Trang trước
              </Button>
              <span className="text-[13px] text-subtle">
                Trang {page}/{pages}
              </span>
              <Button
                variant="outline"
                disabled={page >= pages}
                onClick={() => setPage((value) => value + 1)}
              >
                Trang sau
              </Button>
            </div>
          )}
        </>
      )}
    </Section>
  );
}
