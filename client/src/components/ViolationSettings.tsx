import { VIOLATION_LABELS, VIOLATION_TYPES, type ProctoringDefaults } from '@app/shared';

export function ViolationSettings({
  values,
  onChange,
}: {
  values: ProctoringDefaults;
  onChange: (patch: Partial<ProctoringDefaults>) => void;
}) {
  const { countedTypes, phoneDetection } = values;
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
                ...(type === '11' && checked && { phoneDetection: true }),
              })
            }
          />
          <span>
            {type} · {VIOLATION_LABELS[type]}
          </span>
        </label>
      ))}
      <label className="flex min-h-11 items-center gap-2 pl-7">
        <input
          type="checkbox"
          className="size-5 shrink-0 accent-[var(--color-primary)]"
          disabled={cameraOff}
          checked={!!phoneDetection}
          onChange={({ target: { checked } }) =>
            onChange({
              phoneDetection: checked,
              countedTypes: countedTypes.filter((type) => type !== '11'),
            })
          }
        />
        <span>Bật nhận diện điện thoại (thử nghiệm)</span>
      </label>
      <p className="pl-7 text-[13px] text-subtle">
        {cameraOff
          ? 'Bật giám sát và camera để sử dụng mã 11.'
          : 'Chọn mã 11 để bật nhận diện và tính vi phạm. Nếu chỉ bật nhận diện, giám thị có thể xem lại mà không tăng số cảnh báo.'}
      </p>
    </fieldset>
  );
}
