import type {
  FillBlankAnswer,
  LearnerAnswer,
  LearnerQuestion,
  MatchingAnswer,
  MultipleChoiceAnswer,
  Option,
  OrderingAnswer,
  SingleChoiceAnswer,
} from '@app/shared';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useId, useState, type ComponentType, type DragEvent } from 'react';
import { Button } from '@/components/ui/button';
import { kindOf, type QuestionKind } from './editor-model';

/**
 * How a learner sees one question (section 3.3, Factory: the attempt page asks for the view of
 * a kind and needs to know nothing else). Views receive the shown part only, never the answer.
 * The attempt page passes the learner's answer in and gets every change out; the editor's
 * preview passes nothing and the view keeps its own state.
 */
interface ViewProps<Content, Answer> {
  content: Content;
  answer: Answer | undefined;
  onAnswer: (answer: Answer) => void;
  /** Bigger text and tap targets for taking the exam (section 10.5). */
  large: boolean;
}

type ChoiceContent = { stem: string; options: Option[] };
type CardContent = { mode: 'dien_cho_trong' | 'sap_xep'; stem: string; items: Option[] };
type MatchContent = { stem: string; left: Option[]; right: Option[] };

const select = 'h-11 min-w-0 rounded-md border border-border-strong bg-surface px-2 text-base';

function Stem({ text, large }: { text: string; large: boolean }) {
  return (
    <p className={`font-medium whitespace-pre-wrap ${large ? 'text-[17px] md:text-lg' : ''}`}>
      {text}
    </p>
  );
}

function ChoiceView({
  content,
  multiple,
  chosen,
  onToggle,
  large,
}: {
  content: ChoiceContent;
  multiple: boolean;
  chosen: string[];
  onToggle: (id: string, checked: boolean) => void;
  large: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend
        className={`mb-1 font-medium whitespace-pre-wrap ${large ? 'text-[17px] md:text-lg' : ''}`}
      >
        {content.stem}
      </legend>
      <p className="text-[13px] text-subtle">
        {multiple ? 'Chọn tất cả đáp án đúng.' : 'Chọn một đáp án.'}
      </p>
      {content.options.map((option, index) => {
        const checked = chosen.includes(option.id);
        return (
          <label
            key={option.id}
            className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${
              large ? 'min-h-14 text-base' : 'min-h-11'
            } ${
              checked
                ? 'border-2 border-primary bg-primary-soft font-medium'
                : 'border-border-strong bg-surface'
            }`}
          >
            <input
              type={multiple ? 'checkbox' : 'radio'}
              name={name}
              checked={checked}
              onChange={(event) => onToggle(option.id, event.target.checked)}
              className="size-5 shrink-0 accent-primary"
            />
            <span className="font-medium">{String.fromCharCode(65 + index)}.</span>
            <span className="whitespace-pre-wrap">{option.text}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

function SingleChoiceView({
  content,
  answer,
  onAnswer,
  large,
}: ViewProps<ChoiceContent, SingleChoiceAnswer>) {
  return (
    <ChoiceView
      content={content}
      multiple={false}
      chosen={answer?.choice ? [answer.choice] : []}
      onToggle={(id) => onAnswer({ choice: id })}
      large={large}
    />
  );
}

function MultipleChoiceView({
  content,
  answer,
  onAnswer,
  large,
}: ViewProps<ChoiceContent, MultipleChoiceAnswer>) {
  const chosen = answer?.choices ?? [];
  return (
    <ChoiceView
      content={content}
      multiple
      chosen={chosen}
      onToggle={(id, checked) =>
        onAnswer({
          // Kept in the order of the options, whatever the order of the clicks.
          choices: content.options
            .map((option) => option.id)
            .filter((option) => (option === id ? checked : chosen.includes(option))),
        })
      }
      large={large}
    />
  );
}

const CARD_TYPE = 'application/x-card-id';

/**
 * Cards go into blanks by dragging (computers) or by tapping a card, then a blank (phones,
 * section 10.6). A card fills one blank at a time; tapping a filled blank empties it.
 */
function FillBlankView({
  content,
  answer,
  onAnswer,
  large,
}: ViewProps<CardContent, FillBlankAnswer>) {
  const [picked, setPicked] = useState<string | null>(null);
  const blanks = answer?.blanks ?? {};
  const textOf = (id: string) => content.items.find((item) => item.id === id)?.text ?? '';
  const used = new Set(Object.values(blanks).filter(Boolean));
  const place = (blank: string, card: string) => {
    const next = Object.fromEntries(Object.entries(blanks).filter(([, value]) => value !== card));
    onAnswer({ blanks: { ...next, [blank]: card } });
    setPicked(null);
  };
  const empty = (blank: string) => {
    const next = { ...blanks };
    delete next[blank];
    onAnswer({ blanks: next });
  };
  const parts = content.stem.split(/(\[\[\d+\]\])/g);

  return (
    <div className="flex flex-col gap-3">
      <p className={`leading-[3rem] whitespace-pre-wrap ${large ? 'text-[17px] md:text-lg' : ''}`}>
        {parts.map((part, index) => {
          const blank = /^\[\[(\d+)\]\]$/.exec(part)?.[1];
          if (!blank) return <span key={index}>{part}</span>;
          const card = blanks[blank];
          return (
            <button
              key={index}
              type="button"
              aria-label={
                card
                  ? `Chỗ trống ${blank}: ${textOf(card)}. Bấm để bỏ thẻ ra.`
                  : `Chỗ trống ${blank}${picked ? `: đặt thẻ "${textOf(picked)}" vào đây` : ''}`
              }
              onClick={() => (picked ? place(blank, picked) : card ? empty(blank) : undefined)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event: DragEvent) => {
                event.preventDefault();
                const dropped = event.dataTransfer.getData(CARD_TYPE);
                if (dropped) place(blank, dropped);
              }}
              className={`mx-1 inline-flex min-h-11 min-w-24 items-center justify-center rounded-lg border-2 px-3 align-middle ${
                card
                  ? 'border-primary bg-primary-soft font-medium'
                  : 'border-dashed border-border-strong bg-surface text-subtle'
              }`}
            >
              {card ? textOf(card) : `(${blank})`}
            </button>
          );
        })}
      </p>
      <div>
        <p className="text-[13px] text-subtle">
          Kéo thẻ vào chỗ trống, hoặc chạm một thẻ rồi chạm chỗ trống.
        </p>
        <ul aria-label="Các thẻ" className="mt-2 flex flex-wrap gap-2">
          {content.items
            .filter((item) => !used.has(item.id))
            .map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  draggable
                  aria-pressed={picked === item.id}
                  onDragStart={(event) => event.dataTransfer.setData(CARD_TYPE, item.id)}
                  onClick={() => setPicked(picked === item.id ? null : item.id)}
                  className={`min-h-11 rounded-xl border px-3 py-2 ${large ? 'text-base' : ''} ${
                    picked === item.id
                      ? 'border-2 border-primary bg-primary-soft font-medium'
                      : 'border-border-strong bg-muted'
                  }`}
                >
                  {item.text}
                </button>
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}

/** The cards in the learner's order, moved with Up and Down (both devices, section 10.6). */
function OrderingView({
  content,
  answer,
  onAnswer,
  large,
}: ViewProps<CardContent, OrderingAnswer>) {
  const ids = content.items.map((item) => item.id);
  // Cards added or removed since (the editor's preview) are taken into account.
  const kept = (answer?.order ?? []).filter((id) => ids.includes(id));
  const order = kept.length ? [...kept, ...ids.filter((id) => !kept.includes(id))] : ids;
  const answered = (answer?.order?.length ?? 0) > 0;
  const items = order
    .map((id) => content.items.find((item) => item.id === id))
    .filter((item): item is Option => item !== undefined);
  const move = (index: number, step: -1 | 1) => {
    const next = [...order];
    [next[index], next[index + step]] = [next[index + step]!, next[index]!];
    onAnswer({ order: next });
  };
  return (
    <div className="flex flex-col gap-2">
      <Stem text={content.stem} large={large} />
      <p className="text-[13px] text-subtle">
        Sắp xếp các thẻ theo đúng thứ tự bằng nút lên, xuống.
        {!answered && ' Thứ tự ban đầu chưa được tính là đã trả lời.'}
      </p>
      <ol className="flex flex-col gap-2">
        {items.map((item, index) => (
          <li
            key={item.id}
            className={`flex min-h-11 items-center gap-2 rounded-xl border border-border-strong bg-surface py-1 pr-1 pl-3 ${large ? 'text-base' : ''}`}
          >
            <span className="w-6 shrink-0 font-medium tabular-nums">{index + 1}.</span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap">{item.text}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Đưa "${item.text}" lên`}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Đưa "${item.text}" xuống`}
              disabled={index === items.length - 1}
              onClick={() => move(index, 1)}
            >
              <ArrowDown aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ol>
      {!answered && (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => onAnswer({ order })}
        >
          Giữ thứ tự này
        </Button>
      )}
    </div>
  );
}

/** One list to pick from per left item (both devices, section 10.6). */
function MatchingView({
  content,
  answer,
  onAnswer,
  large,
}: ViewProps<MatchContent, MatchingAnswer>) {
  const pairs = answer?.pairs ?? {};
  return (
    <div className="flex flex-col gap-2">
      <Stem text={content.stem} large={large} />
      <p className="text-[13px] text-subtle">Nối mỗi mục bên trái với một mục bên phải.</p>
      <ul className="flex flex-col gap-2">
        {content.left.map((left) => (
          <li
            key={left.id}
            className={`grid gap-2 rounded-xl border border-border bg-surface p-2 sm:grid-cols-2 sm:items-center ${large ? 'text-base' : ''}`}
          >
            <span className="px-1">{left.text}</span>
            <select
              aria-label={`Nối "${left.text}" với`}
              value={pairs[left.id] ?? ''}
              onChange={(event) => {
                const next = { ...pairs };
                if (event.target.value) next[left.id] = event.target.value;
                else delete next[left.id];
                onAnswer({ pairs: next });
              }}
              className={select}
            >
              <option value="">Chọn mục bên phải</option>
              {content.right.map((right) => (
                <option key={right.id} value={right.id}>
                  {right.text}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Every view takes the content and answer of its own kind; the table only knows the union. */
type AnyView = ComponentType<ViewProps<LearnerQuestion['content'], LearnerAnswer>>;

/** The factory table: one view per kind. */
const VIEWS: Record<QuestionKind, AnyView> = {
  mot_dap_an: SingleChoiceView as unknown as AnyView,
  nhieu_dap_an: MultipleChoiceView as unknown as AnyView,
  dien_cho_trong: FillBlankView as unknown as AnyView,
  sap_xep: OrderingView as unknown as AnyView,
  noi_cap: MatchingView as unknown as AnyView,
};

/**
 * The view of a question, chosen by its kind. With `onAnswer` it shows and reports the
 * learner's answer; without, it keeps one of its own (the editor's preview).
 */
export function QuestionView({
  question,
  answer,
  onAnswer,
  large = false,
}: {
  question: Pick<LearnerQuestion, 'type' | 'content'>;
  answer?: LearnerAnswer;
  onAnswer?: (answer: LearnerAnswer) => void;
  large?: boolean;
}) {
  const kind = kindOf({ type: question.type, ...question.content });
  // The preview's own answer belongs to one kind: changing the kind starts again.
  const [own, setOwn] = useState<{ kind: QuestionKind; answer: LearnerAnswer } | undefined>();
  const View = VIEWS[kind];
  return (
    <View
      content={question.content}
      answer={onAnswer ? answer : own?.kind === kind ? own.answer : undefined}
      onAnswer={onAnswer ?? ((value) => setOwn({ kind, answer: value }))}
      large={large}
    />
  );
}
