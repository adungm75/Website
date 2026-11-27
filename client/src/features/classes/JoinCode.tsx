import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** A join code in large type with a copy button, ready to read out or paste into a chat. */
export function JoinCode({ code, large = false }: { code: string; large?: boolean }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // No clipboard (old browser, no permission): the code is on screen to copy by hand.
    }
  }

  return (
    <div className="flex items-center gap-1">
      <span className="text-[13px] text-subtle">Mã tham gia</span>
      <span
        data-testid="join-code"
        className={`rounded-md bg-muted px-2 py-1 font-mono font-semibold tracking-widest ${
          large ? 'text-xl' : ''
        }`}
      >
        {code}
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label={copied ? 'Đã chép mã tham gia' : 'Chép mã tham gia'}
        onClick={() => void copy()}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </Button>
    </div>
  );
}
