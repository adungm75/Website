import type { Option } from '@app/shared';

const letter = (index: number) => String.fromCharCode(65 + index);

function textOf(list: Option[] | undefined, id: string): string {
  return list?.find((item) => item.id === id)?.text ?? id;
}

/**
 * A question's right answer said in words, from its shown part and its key (H5,
 * `bai_lam_va_dap_an`). Choices are named by their letter in the attempt's order.
 */
export function rightAnswerText(
  content: Record<string, unknown>,
  answerKey: Record<string, unknown>,
): string[] {
  const options = content.options as Option[] | undefined;
  const items = content.items as Option[] | undefined;
  const left = content.left as Option[] | undefined;
  const right = content.right as Option[] | undefined;
  const choice = (id: string) => {
    const index = options?.findIndex((option) => option.id === id) ?? -1;
    return index >= 0 ? `${letter(index)}. ${options![index]!.text}` : id;
  };

  if ('correctOrder' in answerKey) {
    return (answerKey.correctOrder as string[]).map(
      (id, index) => `${index + 1}. ${textOf(items, id)}`,
    );
  }
  const correct = answerKey.correct;
  if (typeof correct === 'string') return [choice(correct)];
  if (Array.isArray(correct)) {
    // In the order of the letters the learner sees.
    const place = (id: string) => options?.findIndex((option) => option.id === id) ?? 0;
    return [...(correct as string[])].sort((a, b) => place(a) - place(b)).map(choice);
  }
  const pairs = Object.entries(correct as Record<string, string>);
  if (left) return pairs.map(([l, r]) => `${textOf(left, l)} → ${textOf(right, r)}`);
  return pairs
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([blank, card]) => `Chỗ trống ${blank}: ${textOf(items, card)}`);
}
