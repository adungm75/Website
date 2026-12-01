import type * as React from 'react';
import { cn } from 'cn';

/**
 * Text input: 44 px high for touch (section 10.1) and 16 px text, the size below which iOS
 * Safari zooms the page when the field gets focus.
 */
function Input({ className, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      className={cn(
        'h-11 w-full min-w-0 rounded-md border border-border-strong bg-surface px-3 text-base text-foreground placeholder:text-muted-foreground disabled:opacity-50 aria-invalid:border-danger',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
