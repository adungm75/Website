import { QuestionValidator, TextQuestionReader, type ReadQuestion } from '@app/shared';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { usePageTitle } from '@/lib/use-page-title';
import { TYPE_LABELS } from '@/features/questions/editor-model';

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

const reader = new TextQuestionReader();

function answerOf(question: ReadQuestion): string {
  const { correct } = question.draft as { correct: string | string[] };
  const letters = Array.isArray(correct) ? correct : [correct];
  return letters
    .filter(Boolean)
    .map((letter) => letter.toUpperCase())
    .join(', ');
}

/** G4, first step (US-43): paste questions and see at once how they are read. */
export function ImportPage() {
  usePageTitle('Nhập đề');
  const fieldId = useId();
  const [text, setText] = useState('');
  const deferred = useDeferredValue(text);
  const result = useMemo(() => reader.read(deferred), [deferred]);
  const wrong = new Set(result.errors.map((error) => error.question));
  const valid = result.questions.length - wrong.size;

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
          onChange={(event) => setText(event.target.value)}
          placeholder={EXAMPLE}
          rows={14}
          spellCheck={false}
          className="min-h-60 w-full rounded-md border border-border-strong bg-surface p-3 font-mono text-sm"
        />
      </div>

      {result.questions.length > 0 && (
        <section aria-label="Kết quả tách câu" className="flex flex-col gap-3">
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
                  Câu {index + 1} · dòng {question.line} · {TYPE_LABELS[question.draft.type]} ·{' '}
                  {question.draft.points.toLocaleString('vi-VN')} điểm
                  {wrong.has(index + 1) && (
                    <span className="font-medium text-danger-foreground"> · Có lỗi</span>
                  )}
                </p>
                <p className="whitespace-pre-line font-medium">{question.draft.stem}</p>
                <p className="text-[13px]">Đáp án: {answerOf(question) || '—'}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
