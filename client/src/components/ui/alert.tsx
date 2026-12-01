import type * as React from 'react';
import { cn } from 'cn';
import { CircleAlert, CircleCheck, Info, type LucideIcon } from 'lucide-react';

type Tone = 'danger' | 'success' | 'info';

const TONES: Record<Tone, { box: string; icon: LucideIcon; iconColor: string }> = {
  danger: {
    box: 'border-danger-border bg-danger-soft text-danger-foreground',
    icon: CircleAlert,
    iconColor: 'text-danger',
  },
  success: {
    box: 'border-success/30 bg-success-soft text-foreground',
    icon: CircleCheck,
    iconColor: 'text-success',
  },
  info: {
    box: 'border-border bg-primary-soft text-primary-strong',
    icon: Info,
    iconColor: 'text-primary',
  },
};

/**
 * An inline message. Errors interrupt assistive technology (`role="alert"`), the other tones
 * are announced politely. The icon repeats what the colour says (section 10.1).
 */
function Alert({
  tone,
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & { tone: Tone }) {
  const { box, icon: Icon, iconColor } = TONES[tone];
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn('flex gap-2 rounded-lg border p-3', box, className)}
      {...props}
    >
      <Icon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', iconColor)} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export { Alert };
