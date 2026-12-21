import { Eye, EyeOff } from 'lucide-react';
import * as React from 'react';
import { cn } from 'cn';
import { Button } from './button';
import { Input } from './input';

interface TextFieldProps extends React.ComponentProps<'input'> {
  label: string;
  /** Shown under the field in the danger colour and announced with it. */
  error?: string;
  hint?: string;
  revealable?: boolean;
}

function PasswordInput(props: React.ComponentProps<'input'>) {
  const [visible, setVisible] = React.useState(false);
  const Icon = visible ? EyeOff : Eye;
  const label = visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu';

  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? 'text' : 'password'}
        className={cn('pr-12 [&::-ms-reveal]:hidden', props.className)}
        autoCapitalize="none"
        spellCheck={false}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute top-0 right-0 text-subtle"
        aria-label={label}
        title={label}
        aria-controls={props.id}
        disabled={props.disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setVisible((value) => !value)}
      >
        <Icon aria-hidden="true" className="size-5" />
      </Button>
    </div>
  );
}

/** A labelled input with its hint and error wired up for assistive technology. */
function TextField({ label, error, hint, id, revealable, ...props }: TextFieldProps) {
  const Control = revealable && props.type === 'password' ? PasswordInput : Input;
  const generatedId = React.useId();
  const fieldId = id ?? generatedId;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fieldId} className="font-medium">
        {label}
      </label>
      <Control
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
