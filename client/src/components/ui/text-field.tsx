import * as React from 'react';
import { Input } from './input';

interface TextFieldProps extends React.ComponentProps<'input'> {
  label: string;
  /** Shown under the field in the danger colour and announced with it. */
  error?: string;
  hint?: string;
}

/** A labelled input with its hint and error wired up for assistive technology. */
function TextField({ label, error, hint, id, ...props }: TextFieldProps) {
  const generatedId = React.useId();
  const fieldId = id ?? generatedId;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fieldId} className="font-medium">
        {label}
      </label>
      <Input
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
        {...props}
      />
      {hint && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-[13px] text-danger-foreground">
          {error}
        </p>
      )}
    </div>
  );
}

export { TextField };
