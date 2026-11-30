import {
  IMPORT_FILE_EXTENSIONS,
  MAX_IMPORT_FILE_BYTES,
  QuestionValidator,
  TextQuestionReader,
  type ImportFileResult,
  type ReadQuestion,
  type ReadResult,
} from '@app/shared';
import { useMutation } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useDeferredValue, useId, useMemo, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TYPE_LABELS } from '@/features/questions/editor-model';
import { apiFetch, type ApiError } from '@/lib/api';
import { usePageTitle } from '@/lib/use-page-title';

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

function answerOf(question: ReadQuestion): string {
  const { correct } = question.draft as { correct?: unknown };
  if (typeof correct === 'string') return correct.toUpperCase();
  if (Array.isArray(correct)) return correct.map((id) => String(id).toUpperCase()).join(', ');
  return '';
}

const placeOf = (question: ReadQuestion) =>
  question.row !== undefined ? `hàng ${question.row}` : `dòng ${question.line}`;

/** How the questions were read: the count, the errors and one card per question. */
function ReadResultView({ result, label }: { result: ReadResult; label: string }) {
  const wrong = new Set(result.errors.map((error) => error.question));
  const valid = result.questions.length - wrong.size;
  if (result.questions.length === 0) return null;
  return (
    <section aria-label={label} className="flex flex-col gap-3">
      <p className="font-medium">
        {valid} câu hợp lệ · {wrong.size} câu lỗi
      </p>
      {result.errors.length > 0 && (
        // Not an alert: the list changes at each key stroke and would interrupt the reader.
        <div className="rounded-lg border border-danger-border bg-danger-soft p-3 text-danger-foreground">
          <ul className="list-disc pl-5">
            {result.errors.map((error, index) => (
              <li key={index}>{QuestionValidator.describe(error)}</li>
            ))}
          </ul>
        </div>
      )}
      <ol className="flex flex-col gap-2">
        {result.questions.map((question, index) => (
          <li
            key={index}
            className={`rounded-xl border p-3 ${
              wrong.has(index + 1)
                ? 'border-danger-border bg-danger-soft'
                : 'border-border bg-surface'
            }`}
          >
            <p className="text-[13px] text-muted-foreground">
              Câu {index + 1} · {placeOf(question)} · {TYPE_LABELS[question.draft.type]} ·{' '}
              {question.draft.points.toLocaleString('vi-VN')} điểm
              {wrong.has(index + 1) && (
                <span className="font-medium text-danger-foreground"> · Có lỗi</span>
              )}
            </p>
            <p className="whitespace-pre-line font-medium">{question.draft.stem}</p>
            {answerOf(question) && <p className="text-[13px]">Đáp án: {answerOf(question)}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Upload of a Word, Excel or CSV file; a Word file lands in the text box, as if pasted. */
function FileUpload({ onRead }: { onRead: (result: ImportFileResult) => void }) {
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [tooLarge, setTooLarge] = useState(false);
  const upload = useMutation<ImportFileResult, ApiError, File>({
    mutationFn: (chosen) =>
      apiFetch<ImportFileResult>(`/imports/file?name=${encodeURIComponent(chosen.name)}`, {
        method: 'POST',
        file: new Blob([chosen], { type: 'application/octet-stream' }),
      }),
    onSuccess: onRead,
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setTooLarge(true);
      return;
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
            setTooLarge(false);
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
      {tooLarge && <Alert tone="danger">File quá lớn: mỗi file tối đa {MAX_MB} MB.</Alert>}
      {upload.isError && <Alert tone="danger">{upload.error.message}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={!file || upload.isPending}>
          {upload.isPending ? 'Đang đọc file…' : 'Đọc file'}
        </Button>
        <a
          href="/api/imports/template.xlsx"
          download
          className="inline-flex min-h-11 items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline"
        >
          <Download aria-hidden className="size-4" />
          Tải file mẫu Excel
        </a>
      </div>
    </form>
  );
}

/** G4, first step (US-43, US-44): paste questions or upload a file and see how they are read. */
export function ImportPage() {
  usePageTitle('Nhập đề');
  const fieldId = useId();
  const [text, setText] = useState('');
  /** The questions of a spreadsheet, shown until the text box is used again. */
  const [sheet, setSheet] = useState<ImportFileResult | null>(null);
  /** Said when an uploaded file holds no question at all. */
  const [empty, setEmpty] = useState<string | null>(null);
  const deferred = useDeferredValue(text);
  const pasted = useMemo(() => reader.read(deferred), [deferred]);

  function onRead(result: ImportFileResult) {
    setEmpty(
      result.questions.length > 0
        ? null
        : result.source === 'word'
          ? 'File Word không có câu hỏi nào. Hãy viết các câu theo mẫu như khi dán.'
          : 'File không có câu hỏi nào. Mỗi hàng dưới hàng tiêu đề là một câu.',
    );
    if (result.text !== null) {
      setText(result.text);
      setSheet(null);
    } else {
      setSheet(result);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Nhập đề</h1>
      <p className="text-muted-foreground">
        Dán các câu hỏi theo mẫu: mỗi câu cách nhau một dòng trống, lựa chọn bắt đầu bằng "A." hoặc
        "A)", dòng "Đáp án:" ghi chữ cái đúng (nhiều đáp án thì "A, C"). Có thể thêm "Điểm:",
        "Chương:", "Độ khó:"; lựa chọn kết thúc bằng "(cố định)" thì không bị xáo.
      </p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fieldId} className="font-medium">
          Nội dung đề
        </label>
        <textarea
          id={fieldId}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setSheet(null);
            setEmpty(null);
          }}
          placeholder={EXAMPLE}
          rows={14}
          spellCheck={false}
          className="min-h-60 w-full rounded-md border border-border-strong bg-surface p-3 font-mono text-sm"
        />
      </div>
      <FileUpload onRead={onRead} />
      {empty && <Alert tone="info">{empty}</Alert>}

      {sheet ? (
        <ReadResultView result={sheet} label="Kết quả đọc file Excel" />
      ) : (
        <ReadResultView result={pasted} label="Kết quả tách câu" />
      )}
    </div>
  );
}
