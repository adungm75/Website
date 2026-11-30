import {
  questionDraftSchema,
  splitQuestion,
  type BankQuestion,
  type CreateQuestionInput,
  type DuplicateQuestion,
  type Option,
  type QuestionDraft,
} from '@app/shared';
import { useMutation } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { ApiError, apiFetch } from '@/lib/api';
import { useTerms } from '@/lib/school-config';
import { lower } from '@/lib/terms';
import {
  blanksOf,
  emptyModel,
  fromDraft,
  KIND_LABELS,
  nextId,
  toDraft,
  type EditorModel,
  type QuestionKind,
} from './editor-model';
import { QuestionView } from './QuestionView';

type Errors = Record<string, string[]>;

/** Messages by the first part of their path (`options.0.text` → `options`). */
function groupErrors(issues: { path: string; message: string }[]): Errors {
  const errors: Errors = {};
  for (const { path, message } of issues) {
    const key = path.replace(/^draft\./, '').split('.')[0] ?? '';
    (errors[key] ??= []).push(message);
  }
  return errors;
}

function localErrors(draft: QuestionDraft): Errors {
  const result = questionDraftSchema.safeParse(draft);
  return result.success
    ? {}
    : groupErrors(
        result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      );
}

function FieldErrors({ messages, id }: { messages?: string[]; id?: string }) {
  if (!messages?.length) return null;
  return (
    <ul id={id} className="flex flex-col gap-0.5 text-[13px] text-danger-foreground">
      {messages.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}

const inputClass =
  'h-11 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-3 text-base';

/** A list of choices, cards or match items with add, remove and (optionally) reorder. */
function OptionRows({
  label,
  options,
  onChange,
  idPrefix,
  addLabel,
  mark,
  lockable = false,
  reorder = false,
  errors,
  alsoTaken = [],
}: {
  label: string;
  options: Option[];
  onChange: (options: Option[]) => void;
  idPrefix: 'letter' | 'i' | 'r';
  addLabel: string;
  /** The "right answer" control in front of each row. */
  mark?: (option: Option, index: number) => ReactNode;
  lockable?: boolean;
  reorder?: boolean;
  errors?: string[];
  /** Ids used elsewhere in the same question, which a new row must not take. */
  alsoTaken?: Option[];
}) {
  const set = (index: number, change: Partial<Option>) =>
    onChange(options.map((option, i) => (i === index ? { ...option, ...change } : option)));
  const move = (index: number, by: number) => {
    const next = [...options];
    const [moved] = next.splice(index, 1);
    next.splice(index + by, 0, moved!);
    onChange(next);
  };
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 font-medium">{label}</legend>
      {options.map((option, index) => (
        <div key={option.id} className="flex flex-wrap items-center gap-2">
          {mark?.(option, index)}
          <input
            aria-label={`${label} ${index + 1}`}
            value={option.text}
            onChange={(event) => set(index, { text: event.target.value })}
            className={inputClass}
          />
          {lockable && (
            <label className="flex min-h-11 items-center gap-1 text-[13px]">
              <input
                type="checkbox"
                checked={option.locked ?? false}
                onChange={(event) => set(index, { locked: event.target.checked || undefined })}
                className="size-4 accent-primary"
              />
              Giữ vị trí
            </label>
          )}
          {reorder && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Đưa ${label.toLocaleLowerCase('vi')} ${index + 1} lên`}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Đưa ${label.toLocaleLowerCase('vi')} ${index + 1} xuống`}
                disabled={index === options.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Xóa ${label.toLocaleLowerCase('vi')} ${index + 1}`}
            onClick={() => onChange(options.filter((_, i) => i !== index))}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ))}
      <div>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            onChange([...options, { id: nextId([...options, ...alsoTaken], idPrefix), text: '' }])
          }
        >
          <Plus aria-hidden="true" />
          {addLabel}
        </Button>
      </div>
      <FieldErrors messages={errors} />
    </fieldset>
  );
}

/** The fields of the chosen kind. */
function KindFields({
  model,
  update,
  errors,
}: {
  model: EditorModel;
  update: (change: Partial<EditorModel>) => void;
  errors: Errors;
}) {
  const group = useId();
  switch (model.kind) {
    case 'mot_dap_an':
    case 'nhieu_dap_an': {
      const multiple = model.kind === 'nhieu_dap_an';
      return (
        <>
          <OptionRows
            label="Lựa chọn"
            options={model.options}
            onChange={(options) =>
              update({
                options,
                correct: model.correct.filter((id) => options.some((option) => option.id === id)),
              })
            }
            idPrefix="letter"
            addLabel="Thêm lựa chọn"
            lockable
            errors={errors.options}
            mark={(option, index) => (
              <input
                type={multiple ? 'checkbox' : 'radio'}
                name={group}
                aria-label={`Lựa chọn ${index + 1} là đáp án đúng`}
                checked={model.correct.includes(option.id)}
                onChange={(event) =>
                  update({
                    correct: multiple
                      ? event.target.checked
                        ? [...model.correct, option.id]
                        : model.correct.filter((id) => id !== option.id)
                      : [option.id],
                  })
                }
                className="size-5 accent-primary"
              />
            )}
          />
          <FieldErrors messages={errors.correct} />
          {multiple && (
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={model.partialCredit}
                onChange={(event) => update({ partialCredit: event.target.checked })}
                className="size-5 accent-primary"
              />
              Chấm điểm từng phần (chọn đúng một số đáp án vẫn được một phần điểm)
            </label>
          )}
        </>
      );
    }
    case 'dien_cho_trong':
      return (
        <>
          <OptionRows
            label="Thẻ"
            options={model.items}
            onChange={(items) => update({ items })}
            idPrefix="i"
            addLabel="Thêm thẻ"
            errors={errors.items}
          />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-medium">Đáp án của từng chỗ trống</legend>
            {blanksOf(model.stem).length === 0 && (
              <p className="text-[13px] text-subtle">
                Viết [[1]], [[2]]… vào nội dung ở chỗ cần điền.
              </p>
            )}
            {blanksOf(model.stem).map((blank) => (
              <label key={blank} className="flex flex-wrap items-center gap-2">
                <span className="w-28">Chỗ trống [[{blank}]]</span>
                <select
                  value={model.blanks[blank] ?? ''}
                  onChange={(event) =>
                    update({ blanks: { ...model.blanks, [blank]: event.target.value } })
                  }
                  className={inputClass}
                >
                  <option value="">Chọn thẻ</option>
                  {model.items.map((item, index) => (
                    <option key={item.id} value={item.id}>
                      {item.text || `Thẻ ${index + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <FieldErrors messages={errors.correct} />
          </fieldset>
        </>
      );
    case 'sap_xep':
      return (
        <>
          <p className="text-[13px] text-subtle">
            Nhập các thẻ theo đúng thứ tự; khi thi, thứ tự sẽ được xáo trộn.
          </p>
          <OptionRows
            label="Thẻ"
            options={model.items}
            onChange={(items) => update({ items })}
            idPrefix="i"
            addLabel="Thêm thẻ"
            reorder
            errors={[...(errors.items ?? []), ...(errors.correctOrder ?? [])]}
          />
        </>
      );
    case 'noi_cap': {
      const setPair = (index: number, side: 'left' | 'right', text: string) =>
        update({
          pairs: model.pairs.map((pair, i) =>
            i === index ? { ...pair, [side]: { ...pair[side], text } } : pair,
          ),
        });
      const allIds = (prefix: 'l' | 'r') => [
        ...model.pairs.map((pair) => pair[prefix === 'l' ? 'left' : 'right']),
        ...model.distractors,
      ];
      return (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-medium">Các cặp đúng</legend>
            {model.pairs.map((pair, index) => (
              <div key={pair.left.id} className="flex flex-wrap items-center gap-2">
                <input
                  aria-label={`Cột trái, cặp ${index + 1}`}
                  value={pair.left.text}
                  onChange={(event) => setPair(index, 'left', event.target.value)}
                  className={inputClass}
                />
                <span aria-hidden="true">↔</span>
                <input
                  aria-label={`Cột phải, cặp ${index + 1}`}
                  value={pair.right.text}
                  onChange={(event) => setPair(index, 'right', event.target.value)}
                  className={inputClass}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Xóa cặp ${index + 1}`}
                  onClick={() => update({ pairs: model.pairs.filter((_, i) => i !== index) })}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            ))}
            <div>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  update({
                    pairs: [
                      ...model.pairs,
                      {
                        left: { id: nextId(allIds('l'), 'l'), text: '' },
                        right: { id: nextId(allIds('r'), 'r'), text: '' },
                      },
                    ],
                  })
                }
              >
                <Plus aria-hidden="true" />
                Thêm cặp
              </Button>
            </div>
            <FieldErrors
              messages={[
                ...(errors.left ?? []),
                ...(errors.right ?? []),
                ...(errors.correct ?? []),
              ]}
            />
          </fieldset>
          <OptionRows
            label="Mục gây nhiễu ở cột phải"
            options={model.distractors}
            onChange={(distractors) => update({ distractors })}
            idPrefix="r"
            addLabel="Thêm mục gây nhiễu"
            alsoTaken={model.pairs.map((pair) => pair.right)}
          />
        </>
      );
    }
  }
}

/**
 * G3 editor for the four kinds of question, with a preview built from exactly what a learner
 * will receive (the shown part of the stored question). Given `onDone` instead of `onSaved`,
 * it edits a question of a draft (G4): the checked question is handed back, nothing is saved.
 */
export function QuestionEditor({
  subjectId,
  chapters,
  initial,
  initialDraft,
  onSaved,
  onDone,
  onCancel,
}: {
  subjectId: string;
  chapters: string[];
  initial?: BankQuestion;
  /** A question of a draft, possibly still wrong. */
  initialDraft?: QuestionDraft;
  onSaved?: (question: BankQuestion) => void;
  onDone?: (draft: QuestionDraft) => void;
  onCancel: () => void;
}) {
  const chapterList = useId();
  const learner = lower(useTerms().learner);
  const [model, setModel] = useState<EditorModel>(() =>
    initial ? fromDraft(initial.draft) : initialDraft ? fromDraft(initialDraft) : emptyModel(),
  );
  const [submitted, setSubmitted] = useState(false);
  const [duplicate, setDuplicate] = useState<DuplicateQuestion['duplicateOf'] | null>(null);
  const update = (change: Partial<EditorModel>) =>
    setModel((current) => ({ ...current, ...change }));

  const draft = toDraft(model);
  const save = useMutation({
    mutationFn: (force: boolean) => {
      const body = { draft, ...(force && { force: true }) };
      return initial
        ? apiFetch<BankQuestion>(`/questions/${initial.id}`, { method: 'PATCH', body })
        : apiFetch<BankQuestion>('/questions', {
            method: 'POST',
            body: { subjectId, ...body } satisfies CreateQuestionInput,
          });
    },
    onSuccess: (question) => onSaved?.(question),
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'DUPLICATE_QUESTION') {
        setDuplicate((error.details as DuplicateQuestion).duplicateOf);
      }
    },
  });

  const serverErrors =
    save.error instanceof ApiError && Array.isArray(save.error.details)
      ? groupErrors(save.error.details as { path: string; message: string }[])
      : {};
  const errors = submitted ? { ...localErrors(draft), ...serverErrors } : serverErrors;
  const formError =
    save.error && !duplicate && Object.keys(serverErrors).length === 0 ? save.error.message : null;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    setDuplicate(null);
    if (Object.keys(localErrors(draft)).length > 0) return;
    if (onDone) onDone(draft);
    else save.mutate(false);
  }

  // Shown while still incomplete too: the shown part never depends on the answer.
  const preview = splitQuestion(draft);

  return (
    <form
      aria-label={initial || initialDraft ? 'Sửa câu hỏi' : 'Thêm câu hỏi'}
      onSubmit={onSubmit}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${chapterList}-kind`} className="font-medium">
          Loại câu
        </label>
        <select
          id={`${chapterList}-kind`}
          value={model.kind}
          onChange={(event) => update({ kind: event.target.value as QuestionKind })}
          className="h-11 rounded-md border border-border-strong bg-surface px-3 text-base"
        >
          {(Object.keys(KIND_LABELS) as QuestionKind[]).map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${chapterList}-stem`} className="font-medium">
          Nội dung câu hỏi
        </label>
        <textarea
          id={`${chapterList}-stem`}
          value={model.stem}
          onChange={(event) => update({ stem: event.target.value })}
          rows={3}
          aria-invalid={errors.stem ? true : undefined}
          aria-describedby={errors.stem ? `${chapterList}-stem-error` : undefined}
          className="min-h-24 rounded-md border border-border-strong bg-surface px-3 py-2 text-base"
        />
        <FieldErrors id={`${chapterList}-stem-error`} messages={errors.stem} />
      </div>

      <KindFields model={model} update={update} errors={errors} />

      <div className="grid gap-3 sm:grid-cols-3">
        <TextField
          label="Điểm mặc định"
          type="number"
          step="0.25"
          min="0.25"
          value={Number.isNaN(model.points) ? '' : model.points}
          onChange={(event) => update({ points: event.target.valueAsNumber })}
          error={errors.points?.join(' ')}
        />
        <TextField
          label="Chương"
          list={`${chapterList}-chapters`}
          value={model.chapter}
          onChange={(event) => update({ chapter: event.target.value })}
          error={errors.chapter?.join(' ')}
        />
        <datalist id={`${chapterList}-chapters`}>
          {chapters.map((chapter) => (
            <option key={chapter} value={chapter} />
          ))}
        </datalist>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${chapterList}-difficulty`} className="font-medium">
            Độ khó
          </label>
          <select
            id={`${chapterList}-difficulty`}
            value={model.difficulty}
            onChange={(event) =>
              update({ difficulty: event.target.value as EditorModel['difficulty'] })
            }
            className="h-11 rounded-md border border-border-strong bg-surface px-3 text-base"
          >
            <option value="">Không ghi</option>
            <option value="de">Dễ</option>
            <option value="trung_binh">Trung bình</option>
            <option value="kho">Khó</option>
          </select>
        </div>
      </div>

      <section
        aria-label="Xem trước"
        className="flex flex-col gap-2 rounded-xl border border-dashed border-border-strong p-4"
      >
        <p className="text-xs font-medium text-muted-foreground">
          Xem trước: {learner} sẽ thấy như sau (không có đáp án)
        </p>
        <QuestionView question={preview} />
      </section>

      {duplicate && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-warning-border bg-warning-soft p-3"
        >
          <p className="font-medium">Ngân hàng của môn này đã có câu cùng nội dung:</p>
          <p className="whitespace-pre-wrap text-subtle">{duplicate.stem}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => save.mutate(true)} disabled={save.isPending}>
              {initial ? 'Vẫn lưu' : 'Vẫn thêm'}
            </Button>
            <Button type="button" variant="outline" onClick={onCancel}>
              Bỏ qua
            </Button>
          </div>
        </div>
      )}
      {formError && <Alert tone="danger">{formError}</Alert>}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {onDone ? 'Xong' : 'Lưu câu hỏi'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={save.isPending}>
          Hủy
        </Button>
      </div>
    </form>
  );
}
