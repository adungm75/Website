const STEPS = ['Chọn cách nhập', 'Xem trước và sửa', 'Tạo đề'] as const;

/** The step bar of G4 (section 10.9): where the teacher is in the three steps. */
export function ImportSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol aria-label="Các bước nhập đề" className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
      {STEPS.map((label, index) => {
        const step = index + 1;
        const state = step < current ? 'xong' : step === current ? 'hiện tại' : 'sau';
        return (
          <li
            key={label}
            aria-current={step === current ? 'step' : undefined}
            className={`flex items-center gap-1.5 ${
              step === current ? 'font-semibold text-foreground' : 'text-muted-foreground'
            }`}
          >
            <span
              aria-hidden
              className={`flex size-6 items-center justify-center rounded-full border ${
                step === current
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border-strong'
              }`}
            >
              {step < current ? '✓' : step}
            </span>
            {label}
            <span className="sr-only"> ({state})</span>
          </li>
        );
      })}
    </ol>
  );
}
