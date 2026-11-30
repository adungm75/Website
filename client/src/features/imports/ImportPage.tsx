import {
  IMPORT_FILE_EXTENSIONS,
  MAX_IMPORT_FILE_BYTES,
  TextQuestionReader,
  type DraftDetail,
  type DraftSummary,
  type ImportTextInput,
  type Subject,
} from '@app/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useDeferredValue, useId, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import { apiFetch, type ApiError } from '@/lib/api';
import { usePageTitle } from '@/lib/use-page-title';
import { ImportSteps } from './ImportSteps';
import { SOURCE_LABELS } from './labels';

/** The example of section 8.11, shown in the empty box. */
const EXAMPLE = `Câu 1. Mô hình quy trình nào chia hệ thống thành nhiều bản tăng trưởng?
A. Mô hình thác nước
B. Mô hình phát triển tăng dần
C. Mô hình chữ V
Đáp án: B

Câu 2. Những hoạt động nào thuộc kỹ nghệ yêu cầu?
A) Phỏng vấn người dùng
B) Viết kiểm thử đơn vị
C) Kiểm tra tính nhất quán của yêu cầu
ANSWER: A, C
Điểm: 2`;

const MAX_MB = MAX_IMPORT_FILE_BYTES / 1024 / 1024;

const reader = new TextQuestionReader();

const selectClass = 'h-11 rounded-md border border-border-strong bg-surface px-3 text-base';

function SubjectField({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const fieldId = useId();
  const subjects = useQuery<Subject[], ApiError>({
    queryKey: ['subjects'],
    queryFn: ({ signal }) => apiFetch<Subject[]>('/subjects', { signal }),
  });
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fieldId} className="font-medium">
        Môn học
      </label>
      <select
        id={fieldId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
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
  );
}

/** Upload of a Word, Excel or CSV file, which becomes a draft. */
function FileUpload({
  subjectId,
  onCreated,
}: {
  subjectId: string;
  onCreated: (draft: DraftDetail) => void;
}) {
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const upload = useMutation<DraftDetail, ApiError, File>({
    mutationFn: (chosen) =>
      apiFetch<DraftDetail>(
        `/imports/file?subjectId=${encodeURIComponent(subjectId)}&name=${encodeURIComponent(chosen.name)}`,
        { method: 'POST', file: new Blob([chosen], { type: 'application/octet-stream' }) },
      ),
    onSuccess: onCreated,
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    if (!subjectId) return setProblem('Vui lòng chọn môn học trước.');
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      return setProblem(`File quá lớn: mỗi file tối đa ${MAX_MB} MB.`);
    }
    upload.mutate(file);
  }

  return (
    <form
      aria-label="Tải file đề"
      onSubmit={onSubmit}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fileId} className="font-medium">
          Hoặc tải file Word, Excel
        </label>
        <input
          id={fileId}
          type="file"
          accept={IMPORT_FILE_EXTENSIONS.join(',')}
          aria-describedby={`${fileId}-hint`}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setProblem(null);
            upload.reset();
          }}
          className="min-h-11 text-sm file:mr-3 file:h-11 file:rounded-md file:border file:border-border-strong file:bg-surface file:px-3"
        />
        <p id={`${fileId}-hint`} className="text-xs text-muted-foreground">
          Word (.docx) viết theo cùng mẫu như khi dán, gõ tay "A.", "B." (không dùng đánh số tự động
          của Word). Excel (.xlsx) theo file mẫu, có đủ 4 loại câu; .csv lưu dạng "CSV UTF-8" (ngăn
          cột bằng dấu phẩy). Tối đa {MAX_MB} MB.
        </p>
      </div>
      {problem && <Alert tone="danger">{problem}</Alert>}
      {upload.isError && <Alert tone="danger">{upload.error.message}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={!file || upload.isPending}>
          {upload.isPending ? 'Đang đọc file…' : 'Đọc file và xem trước'}
        </Button>
        <a
          href="/api/imports/template.xlsx"
          download
          className="inline-flex min-h-11 items-center gap-1.5 font-medium text-primary underline underline-offset-4"
        >
          <Download aria-hidden className="size-4" />
          Tải file mẫu Excel
        </a>
      </div>
    </form>
  );
}

/** Drafts still waiting for "Tạo đề", to come back to. */
function OpenDrafts() {
  const drafts = useQuery<DraftSummary[], ApiError>({
    queryKey: ['drafts'],
    queryFn: ({ signal }) => apiFetch<DraftSummary[]>('/drafts', { signal }),
  });
  if (drafts.isError) {
    return (
      <p className="text-sm text-muted-foreground">
        Không tải được danh sách bản nháp.{' '}
        <Button variant="link" className="h-auto p-0" onClick={() => void drafts.refetch()}>
          Thử lại
        </Button>
      </p>
    );
  }
  if (!drafts.data?.length) return null;
  return (
    <section aria-labelledby="open-drafts" className="flex flex-col gap-2">
      <h2 id="open-drafts" className="text-base font-semibold">
        Bản nháp chưa tạo đề
      </h2>
      <ul className="flex flex-col gap-1.5">
        {drafts.data.map((draft) => (
          <li key={draft.id} className="text-sm">
            <TextLink to={`/gv/nhap-de/${draft.id}`}>
              {draft.subject.code} · {SOURCE_LABELS[draft.source]} · {draft.questionCount} câu
            </TextLink>
            {draft.errorCount > 0 && (
              <span className="text-danger-foreground"> · {draft.errorCount} câu lỗi</span>
            )}
            <span className="text-muted-foreground">
              {' '}
              · {new Date(draft.createdAt).toLocaleString('vi-VN')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** G4, step 1 (US-43 to US-45): paste questions or upload a file, for a subject. */
export function ImportPage() {
  usePageTitle('Nhập đề');
  const navigate = useNavigate();
  const fieldId = useId();
  const [subjectId, setSubjectId] = useState('');
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const deferred = useDeferredValue(text);
  const read = useMemo(() => reader.read(deferred), [deferred]);
  const wrong = new Set(read.errors.map((error) => error.question)).size;

  const open = (draft: DraftDetail) => void navigate(`/gv/nhap-de/${draft.id}`);
  const paste = useMutation<DraftDetail, ApiError, ImportTextInput>({
    mutationFn: (body) => apiFetch<DraftDetail>('/imports/text', { method: 'POST', body }),
    onSuccess: open,
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setProblem(null);
    if (!subjectId) return setProblem('Vui lòng chọn môn học trước.');
    if (text.trim() === '') return setProblem('Vui lòng dán nội dung đề.');
    paste.mutate({ subjectId, text });
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Nhập đề</h1>
      <ImportSteps current={1} />
      <SubjectField value={subjectId} onChange={setSubjectId} />
      <form aria-label="Dán đề" onSubmit={onSubmit} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={fieldId} className="font-medium">
            Nội dung đề
          </label>
          <p id={`${fieldId}-hint`} className="text-[13px] text-muted-foreground">
            Mỗi câu cách nhau một dòng trống, lựa chọn bắt đầu bằng "A." hoặc "A)", dòng "Đáp án:"
            ghi chữ cái đúng (nhiều đáp án thì "A, C"). Có thể thêm "Điểm:", "Chương:", "Độ khó:";
            lựa chọn kết thúc bằng "(cố định)" thì không bị xáo.
          </p>
          <textarea
            id={fieldId}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={EXAMPLE}
            aria-describedby={`${fieldId}-hint`}
            rows={14}
            spellCheck={false}
            className="min-h-60 w-full rounded-md border border-border-strong bg-surface p-3 font-mono text-sm"
          />
          {read.questions.length > 0 && (
            <p className="text-[13px] text-muted-foreground">
              Nhận ra {read.questions.length} câu
              {wrong > 0 && `, ${wrong} câu có lỗi (xem và sửa ở bước sau)`}.
            </p>
          )}
        </div>
        {problem && <Alert tone="danger">{problem}</Alert>}
        {paste.isError && <Alert tone="danger">{paste.error.message}</Alert>}
        <div>
          <Button type="submit" disabled={paste.isPending}>
            {paste.isPending ? 'Đang tách câu…' : 'Tách câu và xem trước'}
          </Button>
        </div>
      </form>
      <FileUpload subjectId={subjectId} onCreated={open} />
      <OpenDrafts />
    </div>
  );
}
