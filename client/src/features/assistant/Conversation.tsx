import type { AiMessage } from '@app/shared';
import { FileText, Sparkles } from 'lucide-react';
import { memo, useLayoutEffect, useRef, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Button } from '@/components/ui/button';

const PROSE =
  'min-w-0 break-words text-[15px] leading-7 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 ' +
  '[&_p]:my-3 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1 ' +
  '[&_h1]:mt-5 [&_h1]:mb-2 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mt-5 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold ' +
  '[&_h3]:mt-4 [&_h3]:mb-2 [&_h3]:font-semibold [&_strong]:font-semibold ' +
  '[&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-4 [&_blockquote]:border-border-strong [&_blockquote]:pl-4 [&_blockquote]:text-subtle ' +
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[13px] ' +
  '[&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-border [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 ' +
  '[&_table]:my-3 [&_table]:block [&_table]:overflow-x-auto [&_th]:border [&_th]:border-border [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_td]:border [&_td]:border-border [&_td]:px-3 [&_td]:py-1.5';

/** The assistant writes Markdown. Raw HTML stays text, and images are never fetched. */
const Answer = memo(function Answer({ text }: { text: string }) {
  return (
    <div className={PROSE}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={['img']}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});

function AssistantRow({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span
        aria-hidden="true"
        className="mt-0.5 hidden size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong sm:flex"
      >
        <Sparkles className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
        <span className="sr-only">Trợ lý: </span>
        {children}
      </div>
    </div>
  );
}

function Working({ label }: { label: string }) {
  return (
    <p className="flex min-h-8 items-center gap-2 text-subtle">
      <span aria-hidden="true" className="flex gap-1">
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            style={{ animationDelay: `${delay}ms` }}
            className="size-1.5 animate-bounce rounded-full bg-primary motion-reduce:animate-none"
          />
        ))}
      </span>
      {label}
    </p>
  );
}

/** The messages, the newest at the bottom; follows the answer unless the reader scrolled up. */
export function Conversation({
  messages,
  streaming,
  working,
  onOpenDraft,
  children,
}: {
  messages: AiMessage[];
  /** The answer being written, or null. */
  streaming: string | null;
  /** What the assistant is busy with before any text comes. */
  working: string | null;
  onOpenDraft: (draftId: string) => void;
  /** Errors, under the last message. */
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useLayoutEffect(() => {
    // A message just sent always brings the reader back down.
    if (messages.at(-1)?.role === 'user' && !streaming) following.current = true;
    if (box.current && following.current) box.current.scrollTop = box.current.scrollHeight;
  }, [messages, streaming, working]);

  return (
    <div
      ref={box}
      role="log"
      aria-label="Tin nhắn"
      tabIndex={0}
      onScroll={({ currentTarget: el }) => {
        following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className="min-h-0 flex-1 overflow-y-auto px-4 py-6"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        {messages.map((message, index) =>
          message.role === 'user' ? (
            <div
              key={index}
              className="max-w-[85%] self-end rounded-2xl rounded-br-sm bg-primary-soft px-4 py-2.5 text-[15px] leading-7 break-words whitespace-pre-wrap"
            >
              <span className="sr-only">Bạn: </span>
              {message.content}
            </div>
          ) : (
            <AssistantRow key={index}>
              <Answer text={message.content} />
              {message.draftId && (
                <Button variant="outline" onClick={() => onOpenDraft(message.draftId!)}>
                  <FileText aria-hidden="true" />
                  Mở bản nháp
                </Button>
              )}
            </AssistantRow>
          ),
        )}
        {(streaming !== null || working !== null) && (
          <AssistantRow>
            {streaming ? (
              <Answer text={streaming} />
            ) : (
              <Working label={working ?? 'Trợ lý đang trả lời…'} />
            )}
          </AssistantRow>
        )}
        {children}
      </div>
    </div>
  );
}
