import { VIOLATION_LABELS, VIOLATION_TYPES, type ProctoringDefaults } from '@app/shared';

export function ViolationSettings({
  values,
  onChange,
}: {
  values: ProctoringDefaults;
  onChange: (patch: Partial<ProctoringDefaults>) => void;
}) {
  const { countedTypes } = values;
  const cameraOff = !values.enabled || values.camera === 'tat';
  return (
    <fieldset className="flex min-w-0 flex-col">
      <legend className="font-medium">Loại vi phạm được tính</legend>
      <p className="text-[13px] text-subtle">
        Mất kết nối mạng chỉ được ghi nhận, không bao giờ tính.
      </p>
      {VIOLATION_TYPES.map((type) => (
        <label key={type} className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-[var(--color-primary)]"
            disabled={type === '11' && cameraOff}
            checked={countedTypes.includes(type)}
            onChange={({ target: { checked } }) =>
              onChange({
                countedTypes: checked
                  ? [...countedTypes, type]
                  : countedTypes.filter((item) => item !== type),
              })
            }
          />
          <span>
            {type} · {VIOLATION_LABELS[type]}
          </span>
        </label>
      ))}
      {cameraOff && (
        <p className="pl-7 text-[13px] text-subtle">Bật giám sát và camera để sử dụng mã 11.</p>
      )}
    </fieldset>
  );
}
