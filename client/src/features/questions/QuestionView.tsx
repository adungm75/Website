import type { LearnerQuestion, Option } from '@app/shared';
import { useId, useState, type ComponentType } from 'react';
import { kindOf, type QuestionKind } from './editor-model';

/**
 * How a learner sees one question (section 3.3, Factory: the attempt page asks for the view of
 * a kind and needs to know nothing else). Views receive the shown part only, never the answer.
 * In increment 3 the attempt page passes the learner's answer in and gets every change out.
 */
interface ViewProps<Content> {
  content: Content;
}

type ChoiceContent = { stem: string; options: Option[] };
type CardContent = { mode: 'dien_cho_trong' | 'sap_xep'; stem: string; items: Option[] };
type MatchContent = { stem: string; left: Option[]; right: Option[] };

const select = 'h-11 min-w-0 rounded-md border border-border-strong bg-surface px-2 text-base';

function Stem({ text }: { text: string }) {
  return <p className="font-medium whitespace-pre-wrap">{text}</p>;
}

function ChoiceView({ content, multiple }: ViewProps<ChoiceContent> & { multiple: boolean }) {
  const name = useId();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 font-medium whitespace-pre-wrap">{content.stem}</legend>
      <p className="text-[13px] text-subtle">
        {multiple ? 'Chọn một hoặc nhiều đáp án.' : 'Chọn một đáp án.'}
      </p>
      {content.options.map((option, index) => (
        <label
          key={option.id}
          className="flex min-h-11 items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2"
        >
          <input
            type={multiple ? 'checkbox' : 'radio'}
            name={name}
            className="size-5 accent-primary"
          />
          <span className="font-medium">{String.fromCharCode(65 + index)}.</span>
          <span className="whitespace-pre-wrap">{option.text}</span>
        </label>
      ))}
    </fieldset>
  );
}

const SingleChoiceView = (props: ViewProps<ChoiceContent>) => (
  <ChoiceView {...props} multiple={false} />
);
const MultipleChoiceView = (props: ViewProps<ChoiceContent>) => <ChoiceView {...props} multiple />;

/** Blanks become pickers here; the attempt page (increment 3) lets cards be dragged into them. */
function FillBlankView({ content }: ViewProps<CardContent>) {
  const [filled, setFilled] = useState<Record<string, string>>({});
  const parts = content.stem.split(/(\[\[\d+\]\])/g);
  return (
    <div className="flex flex-col gap-3">
      <p className="leading-10 whitespace-pre-wrap">
        {parts.map((part, index) => {
          const blank = /^\[\[(\d+)\]\]$/.exec(part)?.[1];
          if (!blank) return <span key={index}>{part}</span>;
          return (
            <select
              key={index}
              aria-label={`Chỗ trống ${blank}`}
              value={filled[blank] ?? ''}
              onChange={(event) => setFilled({ ...filled, [blank]: event.target.value })}
              className={`${select} mx-1 border-dashed`}
            >
              <option value="">({blank})</option>
              {content.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.text}
                </option>
              ))}
            </select>
          );
        })}
      </p>
      <CardTray items={content.items} />
    </div>
  );
}

function CardTray({ items }: { items: Option[] }) {
  return (
    <ul aria-label="Các thẻ" className="flex flex-wrap gap-2">
      {items.map((item) => (
        <li key={item.id} className="rounded-xl border border-border bg-muted px-3 py-2">
          {item.text}
        </li>
      ))}
    </ul>
  );
}

function OrderingView({ content }: ViewProps<CardContent>) {
  return (
    <div className="flex flex-col gap-2">
      <Stem text={content.stem} />
      <p className="text-[13px] text-subtle">Sắp xếp các thẻ theo đúng thứ tự.</p>
      <ol className="flex flex-col gap-2">
        {content.items.map((item) => (
          <li
            key={item.id}
            className="min-h-11 rounded-xl border border-border bg-surface px-3 py-2"
          >
            {item.text}
          </li>
        ))}
      </ol>
    </div>
  );
}

function MatchingView({ content }: ViewProps<MatchContent>) {
  const [pairs, setPairs] = useState<Record<string, string>>({});
  return (
    <div className="flex flex-col gap-2">
      <Stem text={content.stem} />
      <p className="text-[13px] text-subtle">Nối mỗi mục bên trái với một mục bên phải.</p>
      <ul className="flex flex-col gap-2">
        {content.left.map((left) => (
          <li
            key={left.id}
            className="grid gap-2 rounded-xl border border-border bg-surface p-2 sm:grid-cols-2 sm:items-center"
          >
            <span className="px-1">{left.text}</span>
            <select
              aria-label={`Nối "${left.text}" với`}
              value={pairs[left.id] ?? ''}
              onChange={(event) => setPairs({ ...pairs, [left.id]: event.target.value })}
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

/** The factory table: one view per kind. */
const VIEWS: Record<QuestionKind, ComponentType<ViewProps<never>>> = {
  mot_dap_an: SingleChoiceView as ComponentType<ViewProps<never>>,
  nhieu_dap_an: MultipleChoiceView as ComponentType<ViewProps<never>>,
  dien_cho_trong: FillBlankView as ComponentType<ViewProps<never>>,
  sap_xep: OrderingView as ComponentType<ViewProps<never>>,
  noi_cap: MatchingView as ComponentType<ViewProps<never>>,
};

/** The view of a question, chosen by its kind. */
export function QuestionView({
  question,
}: {
  question: Pick<LearnerQuestion, 'type' | 'content'>;
}) {
  const kind = kindOf({ type: question.type, ...question.content });
  const View = VIEWS[kind] as ComponentType<ViewProps<LearnerQuestion['content']>>;
  return <View content={question.content} />;
}
