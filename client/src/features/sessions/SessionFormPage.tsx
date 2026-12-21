import {
  CAMERA_MODES,
  REVIEW_MODES,
  VIOLATION_LABELS,
  VIOLATION_TYPES,
  type ClassSummary,
  type CreateSessionsInput,
  type ExamSummary,
  type SessionConfig,
  type SessionView,
  type UpdateSessionInput,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select-field';
import { TextField } from '@/components/ui/text-field';
import { apiFetch, type ApiError } from '@/lib/api';
import { serverFieldErrors } from '@/lib/form-errors';
import { formatSchoolTime } from '@/lib/school-time';
import { termLabel, useSelectedTerm } from '@/lib/selected-term';
import { usePageTitle } from '@/lib/use-page-title';
import {
  emptyForm,
  formErrors,
  fromSession,
  timeline,
  toCreateInput,
  toUpdateInput,
  type SessionFormValues,
} from './session-form';

const REVIEW_LABELS: Record<SessionConfig['review'], string> = {
  khong: 'Không cho xem',
  chi_diem: 'Chỉ xem điểm',
  bai_lam: 'Xem bài làm',
  bai_lam_va_dap_an: 'Xem bài làm và đáp án đúng',
};
const CAMERA_LABELS: Record<SessionConfig['proctoring']['camera'], string> = {
  tat: 'Tắt',
  tuy_chon: 'Tùy chọn',
  bat_buoc_may_tinh: 'Bắt buộc trên máy tính',
};

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-surface p-4">
      <legend className="px-1 font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

function Check({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2">
      <input
        type="checkbox"
        className="size-5 accent-[var(--color-primary)]"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function Timeline({ values }: { values: SessionFormValues }) {
  const points = timeline(values);
  return (
    <section
      aria-labelledby="session-timeline"
      className="rounded-xl border border-border bg-surface p-4"
    >
      <h2 id="session-timeline" className="font-semibold">
        Dải thời gian
      </h2>
      {points ? (
        <ol className="mt-3 grid gap-3 sm:grid-cols-4">
          {points.map((point) => (
            <li key={point.label} className="border-l-2 border-primary pl-3">
              <p className="text-[13px] text-subtle">{point.label}</p>
              <p className="font-medium tabular-nums">
                {point.at ? formatSchoolTime(point.at) : 'Ngay khi lưu'}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-2 text-subtle">Nhập đủ giờ mở, giờ đóng và thời lượng để xem trước.</p>
      )}
    </section>
  );
}

/**
 * G7: one form for scheduling (one session per chosen class) and for changing a session. Once
 * the session has opened only its close time can move, and only later (US-22 criterion 4).
 */
function SessionForm({
  session,
  initial,
  exams,
  classes,
}: {
  session?: SessionView;
  initial: SessionFormValues;
  exams: ExamSummary[];
  classes: ClassSummary[];
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [values, setValues] = useState(initial);
  const [touched, setTouched] = useState(false);
  // Fields the teacher has changed: their errors show at once, the others after a first save.
  const [edited, setEdited] = useState<ReadonlySet<string>>(new Set());
  const classErrorId = useId();
  const examErrorId = useId();
  const started =
    session !== undefined && session.state !== 'chua_giao' && session.state !== 'da_giao';

  const save = useMutation({
    mutationFn: async (): Promise<void> => {
      if (session) {
        await apiFetch<SessionView>(`/sessions/${session.id}`, {
          method: 'PATCH',
          body: toUpdateInput(values) satisfies UpdateSessionInput,
        });
      } else {
        await apiFetch<SessionView[]>('/sessions', {
          method: 'POST',
          body: toCreateInput(values) satisfies CreateSessionsInput,
        });
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      if (session) queryClient.removeQueries({ queryKey: ['session', session.id] });
      await queryClient.invalidateQueries({ queryKey: ['exams'] });
      await navigate('/gv/ca-thi');
    },
  });

  const mode = session ? 'update' : 'create';
  const local = Object.fromEntries(
    Object.entries(formErrors(values, mode)).filter(
      ([field]) => touched || edited.has(field.split('.')[0]!),
    ),
  );
  const server = serverFieldErrors<string>(save.error);
  const errors = { ...server, ...local };
  const formError = save.error && Object.keys(server).length === 0 ? save.error.message : undefined;
  const exam = exams.find((item) => item.id === values.examId);
  const forExam = exam ? classes.filter((item) => item.subject.id === exam.subject.id) : [];

  const set = (patch: Partial<SessionFormValues>) => {
    setEdited((current) => new Set([...current, ...Object.keys(patch)]));
    setValues((current) => ({ ...current, ...patch }));
  };
  const setConfig = (patch: Partial<SessionConfig>) => {
    setEdited((current) => new Set([...current, 'config']));
    setValues((current) => ({ ...current, config: { ...current.config, ...patch } }));
  };
  const setProctoring = (patch: Partial<SessionConfig['proctoring']>) =>
    setValues((current) => ({
      ...current,
      config: { ...current.config, proctoring: { ...current.config.proctoring, ...patch } },
    }));
  const toggle = <T,>(list: readonly T[], item: T, on: boolean): T[] =>
    on ? [...list, item] : list.filter((value) => value !== item);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(formErrors(values, mode)).length === 0) save.mutate();
  }

  return (
    <form
      aria-label={session ? 'Sửa lịch ca thi' : 'Lên lịch ca thi'}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
    >
      {started && (
        <Alert tone="info">
          Ca thi đã mở: chỉ được lùi giờ đóng. Muốn đổi điều khác, hãy hủy ca và lên lịch ca mới.
        </Alert>
      )}

      <Group title="Đề và lớp">
        {session ? (
          <p>
            {session.exam.title} · {session.classroom.name}
          </p>
        ) : (
          <>
            <SelectField
              label="Đề thi"
              value={values.examId}
              onChange={(examId) => set({ examId, classroomIds: [] })}
            >
              <option value="">Chọn đề đã sẵn sàng</option>
              {exams.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} · {item.subject.name} · {item.questionCount} câu
                </option>
              ))}
            </SelectField>
            {errors.examId && (
              <p id={examErrorId} className="text-[13px] text-danger-foreground">
                {errors.examId}
              </p>
            )}
            {exams.length === 0 && (
              <p className="text-subtle">
                Chưa có đề nào sẵn sàng. Hãy soạn đề và đánh dấu sẵn sàng.
              </p>
            )}
            <fieldset
              className="flex flex-col"
              aria-describedby={errors.classroomIds ? classErrorId : undefined}
            >
              <legend className="font-medium">Lớp (mỗi lớp thành một ca thi)</legend>
              {exam && forExam.length === 0 && (
                <p className="text-subtle">Kì này chưa có lớp nào học môn của đề.</p>
              )}
              {!exam && <p className="text-subtle">Chọn đề trước.</p>}
              {forExam.map((item) => (
                <Check
                  key={item.id}
                  label={`${item.name} (${item.memberCount})`}
                  checked={values.classroomIds.includes(item.id)}
                  onChange={(checked) =>
                    set({ classroomIds: toggle(values.classroomIds, item.id, checked) })
                  }
                />
              ))}
              {errors.classroomIds && (
                <p id={classErrorId} className="text-[13px] text-danger-foreground">
                  {errors.classroomIds}
                </p>
              )}
            </fieldset>
          </>
        )}
        <fieldset disabled={started} className="contents">
          <TextField
            label={session ? 'Tên ca thi' : 'Tên ca thi (để trống thì lấy tên đề)'}
            value={values.title}
            onChange={(event) => set({ title: event.target.value })}
            error={errors.title}
            maxLength={200}
          />
        </fieldset>
      </Group>

      <Group title="Lịch">
        <div className="grid gap-3 sm:grid-cols-2">
          <fieldset disabled={started} className="contents">
            <TextField
              label="Giờ giao (để trống là giao ngay)"
              type="datetime-local"
              value={values.assignAt}
              onChange={(event) => set({ assignAt: event.target.value })}
              error={errors.assignAt}
            />
            <TextField
              label="Giờ mở"
              type="datetime-local"
              value={values.openAt}
              onChange={(event) => set({ openAt: event.target.value })}
              error={errors.openAt}
              required
            />
          </fieldset>
          <TextField
            label="Giờ đóng (hạn chót để bắt đầu làm)"
            type="datetime-local"
            value={values.closeAt}
            onChange={(event) => set({ closeAt: event.target.value })}
            error={errors.closeAt}
            required
          />
          <fieldset disabled={started} className="contents">
            <TextField
              label="Thời lượng (phút)"
              type="number"
              inputMode="numeric"
              min={1}
              value={values.durationMinutes}
              onChange={(event) => set({ durationMinutes: event.target.value })}
              error={errors.durationMinutes}
              required
            />
          </fieldset>
        </div>
        <fieldset disabled={started} className="contents">
          <SelectField
            label="Khi vào thi muộn"
            value={values.lateFullTime ? 'du' : 'cat'}
            onChange={(value) => set({ lateFullTime: value === 'du' })}
          >
            <option value="du">Vẫn đủ thời lượng</option>
            <option value="cat">Cắt theo giờ đóng</option>
          </SelectField>
        </fieldset>
        <p className="text-[13px] text-subtle">Giờ theo giờ Việt Nam (máy chủ là chuẩn).</p>
      </Group>

      <fieldset disabled={started} className="contents">
        <Group title="Làm bài và xem lại">
          <TextField
            label="Số lần làm"
            type="number"
            inputMode="numeric"
            min={1}
            max={10}
            value={values.maxAttempts}
            onChange={(event) => set({ maxAttempts: event.target.value })}
            error={errors.maxAttempts}
          />
          <Check
            label="Xáo trộn thứ tự câu"
            checked={values.config.shuffleQuestions}
            onChange={(shuffleQuestions) => setConfig({ shuffleQuestions })}
          />
          <Check
            label="Xáo trộn đáp án"
            checked={values.config.shuffleOptions}
            onChange={(shuffleOptions) => setConfig({ shuffleOptions })}
          />
          <SelectField
            label="Sau khi nộp, người học được"
            value={values.config.review}
            onChange={(review) => setConfig({ review: review as SessionConfig['review'] })}
          >
            {REVIEW_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {REVIEW_LABELS[mode]}
              </option>
            ))}
          </SelectField>
          <Check
            label="Mở bài làm và đáp án sau một khoảng thời gian kể từ khi ca kết thúc"
            checked={values.config.reviewAfter !== null}
            onChange={(on) => setConfig({ reviewAfter: on ? { amount: 1, unit: 'ngay' } : null })}
          />
          {values.config.reviewAfter && (
            <div className="grid grid-cols-2 gap-2">
              <TextField
                label="Sau K"
                type="number"
                inputMode="numeric"
                min={1}
                value={String(values.config.reviewAfter.amount)}
                onChange={(event) =>
                  setConfig({
                    reviewAfter: {
                      ...values.config.reviewAfter!,
                      amount: Number(event.target.value),
                    },
                  })
                }
                error={errors['config.reviewAfter.amount']}
              />
              <SelectField
                label="Đơn vị"
                value={values.config.reviewAfter.unit}
                onChange={(unit) =>
                  setConfig({
                    reviewAfter: { ...values.config.reviewAfter!, unit: unit as 'gio' | 'ngay' },
                  })
                }
              >
                <option value="gio">giờ</option>
                <option value="ngay">ngày</option>
              </SelectField>
            </div>
          )}
        </Group>

        <Group title="Thiết bị và giám sát">
          <SelectField
            label="Thiết bị được dùng"
            value={values.config.devices}
            onChange={(devices) => setConfig({ devices: devices as SessionConfig['devices'] })}
          >
            <option value="ca_hai">Máy tính và điện thoại</option>
            <option value="chi_may_tinh">Chỉ máy tính</option>
          </SelectField>
          <Check
            label="Bật giám sát"
            checked={values.config.proctoring.enabled}
            onChange={(enabled) => setProctoring({ enabled })}
          />
          {values.config.proctoring.enabled && (
            <>
              <SelectField
                label="Camera"
                value={values.config.proctoring.camera}
                onChange={(camera) =>
                  setProctoring({ camera: camera as SessionConfig['proctoring']['camera'] })
                }
              >
                {CAMERA_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {CAMERA_LABELS[mode]}
                  </option>
                ))}
              </SelectField>
              {values.config.proctoring.camera !== 'tat' && (
                <>
                  <Check
                    label="Phát hiện điện thoại trong khung hình (thử nghiệm)"
                    checked={!!values.config.proctoring.phoneDetection}
                    onChange={(phoneDetection) =>
                      setProctoring({
                        phoneDetection,
                        countedTypes: values.config.proctoring.countedTypes.filter(
                          (t) => t !== '11',
                        ),
                      })
                    }
                  />
                  <p className="text-[13px] text-subtle">
                    Chỉ hoạt động khi bật camera. Mặc định ghi nhận để giám thị xem xét. Kiểm tra độ
                    chính xác trước khi chọn tính vi phạm số 11.
                  </p>
                </>
              )}
              <Check
                label="Yêu cầu toàn màn hình trên mọi thiết bị"
                checked={values.config.proctoring.fullscreen}
                onChange={(fullscreen) => setProctoring({ fullscreen })}
              />
              <fieldset className="flex flex-col">
                <legend className="font-medium">Loại vi phạm được tính</legend>
                <p className="text-[13px] text-subtle">
                  Mất kết nối mạng chỉ được ghi nhận, không bao giờ tính.
                </p>
                {VIOLATION_TYPES.filter(
                  (t) =>
                    t !== '11' ||
                    (values.config.proctoring.camera !== 'tat' &&
                      values.config.proctoring.phoneDetection),
                ).map((type) => (
                  <Check
                    key={type}
                    label={`${type} · ${VIOLATION_LABELS[type]}`}
                    checked={values.config.proctoring.countedTypes.includes(type)}
                    onChange={(checked) =>
                      setProctoring({
                        countedTypes: toggle(values.config.proctoring.countedTypes, type, checked),
                      })
                    }
                  />
                ))}
              </fieldset>
            </>
          )}
        </Group>
      </fieldset>

      <Timeline values={values} />

      {formError && <Alert tone="danger">{formError}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {session
            ? 'Lưu thay đổi'
            : values.classroomIds.length > 1
              ? `Tạo ${values.classroomIds.length} ca thi`
              : 'Tạo ca thi'}
        </Button>
        <Button type="button" variant="outline" onClick={() => void navigate('/gv/ca-thi')}>
          Hủy bỏ
        </Button>
      </div>
    </form>
  );
}

/** `/gv/ca-thi/moi` (optionally `?examId=`). */
export function NewSessionPage() {
  usePageTitle('Lên lịch ca thi');
  const [params] = useSearchParams();
  const { term, terms } = useSelectedTerm();
  const exams = useQuery<ExamSummary[], ApiError>({
    queryKey: ['exams'],
    queryFn: ({ signal }) => apiFetch<ExamSummary[]>('/exams', { signal }),
  });
  const classes = useQuery<ClassSummary[], ApiError>({
    queryKey: ['classes', term?.id],
    queryFn: ({ signal }) =>
      apiFetch<ClassSummary[]>(`/classes?termId=${encodeURIComponent(term!.id)}`, { signal }),
    enabled: term !== undefined,
  });
  // The administrator's proctoring defaults (US-51); without them the form still opens.
  const defaults = useQuery<SessionConfig, ApiError>({
    queryKey: ['session-defaults'],
    queryFn: ({ signal }) => apiFetch<SessionConfig>('/session-defaults', { signal }),
    staleTime: 0,
  });

  let body: ReactNode;
  if (terms.isError) body = <LoadError what="danh sách kì học" query={terms} />;
  else if (terms.isSuccess && !term) body = <p className="text-subtle">Chưa có kì học nào.</p>;
  else if (term && term.status !== 'dang_hoc')
    body = <Alert tone="info">Kì này đã kết thúc nên không giao bài mới được.</Alert>;
  else if (exams.isError) body = <LoadError what="danh sách đề thi" query={exams} />;
  else if (classes.isError) body = <LoadError what="danh sách lớp" query={classes} />;
  else if (!exams.isSuccess || !classes.isSuccess || defaults.isPending) body = <ListSkeleton />;
  else {
    body = (
      <>
        {defaults.isError && (
          <Alert tone="info">
            Không tải được cấu hình giám sát mặc định của trường; biểu mẫu đang dùng mặc định chung.
          </Alert>
        )}
        <SessionForm
          initial={emptyForm(params.get('examId') ?? '', defaults.data)}
          exams={exams.data.filter((exam) => exam.status === 'san_sang')}
          classes={classes.data}
        />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Lên lịch ca thi</h1>
        {term && <p className="mt-1 text-subtle">{termLabel(term)}</p>}
      </div>
      {body}
    </div>
  );
}

/** `/gv/ca-thi/:id/sua` */
export function EditSessionPage() {
  usePageTitle('Sửa lịch ca thi');
  const id = String(useParams().id);
  const session = useQuery<SessionView, ApiError>({
    queryKey: ['session', id],
    queryFn: ({ signal }) => apiFetch<SessionView>(`/sessions/${id}`, { signal }),
  });
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Sửa lịch ca thi</h1>
      {session.isError ? (
        <LoadError what="ca thi" query={session} />
      ) : !session.isSuccess ? (
        <ListSkeleton />
      ) : session.data.state === 'da_huy' || session.data.state === 'da_ket_thuc' ? (
        <Alert tone="info">
          Ca thi này đã {session.data.state === 'da_huy' ? 'bị hủy' : 'kết thúc'} nên không sửa
          được.
        </Alert>
      ) : (
        <SessionForm
          key={session.data.id}
          session={session.data}
          initial={fromSession(session.data)}
          exams={[]}
          classes={[]}
        />
      )}
    </div>
  );
}
