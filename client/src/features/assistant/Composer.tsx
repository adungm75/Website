import { ArrowUp, ListChecks, Square } from 'lucide-react';
import { useId, type FormEvent, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';

/** On a touch keyboard Enter makes a new line, as people expect there. */
const isTouch = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;

/** The message box: Enter sends, Shift+Enter makes a new line. */
export function Composer({
  text,
  onText,
  onSend,
  onStop,
  onCompose,
  busy,
}: {
  text: string;
  onText: (text: string) => void;
  onSend: () => void;
  /** Stops the answer being written; absent when there is nothing to stop. */
  onStop?: (() => void) | undefined;
  onCompose: () => void;
  busy: boolean;
}) {
  const id = useId();
  function submit(event: FormEvent) {
    event.preventDefault();
    onSend();
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter may also end a Vietnamese input-method composition.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || isTouch()) {
      return;
    }
    event.preventDefault();
    onSend();
  }
  return (
    <form
      aria-label="Gửi câu hỏi"
      onSubmit={submit}
      className="rounded-3xl border border-border-strong bg-surface p-2 shadow-sm focus-within:border-primary"
    >
      <label htmlFor={id} className="sr-only">
        Câu hỏi cho trợ lý
      </label>
      <textarea
        id={id}
        value={text}
        onChange={(event) => onText(event.target.value)}
        onKeyDown={onKeyDown}
        rows={1}
        maxLength={4000}
        placeholder="Hỏi trợ lý AI"
        className="field-sizing-content block max-h-48 min-h-11 w-full resize-none bg-transparent px-3 py-2.5 text-base outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" onClick={onCompose} className="rounded-full">
          <ListChecks aria-hidden="true" />
          Soạn bộ đề
        </Button>
        {onStop ? (
          <Button
            type="button"
            size="icon"
            onClick={onStop}
            aria-label="Dừng"
            className="rounded-full"
          >
            <Square aria-hidden="true" className="fill-current" />
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon"
            disabled={busy || !text.trim()}
            aria-label="Gửi"
            className="rounded-full"
          >
            <ArrowUp aria-hidden="true" className="size-5" />
          </Button>
        )}
      </div>
    </form>
  );
}
