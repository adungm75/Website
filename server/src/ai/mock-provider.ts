import { MAX_AI_QUESTIONS, type AiQuestionSet } from '@app/shared';
import type { AiProvider, ChatMessage, JsonSchemaSpec } from './ai-provider';

/** The fixed set the mock answers with: one question of each kind, valid by every rule. */
export const MOCK_QUESTION_SET: AiQuestionSet = {
  questions: [
    {
      kind: 'mot_dap_an',
      stem: 'Mô hình phát triển nào chia hệ thống thành nhiều bản tăng trưởng, mỗi bản giao một phần chức năng chạy được?',
      options: [
        { id: 'a', text: 'Mô hình thác nước', locked: false },
        { id: 'b', text: 'Mô hình phát triển tăng dần', locked: false },
        { id: 'c', text: 'Mô hình chữ V', locked: false },
        { id: 'd', text: 'Mô hình xoắn ốc', locked: false },
      ],
      right: [],
      correct: ['b'],
      points: 1,
      difficulty: 'de',
      chapter: 'Quy trình phần mềm',
    },
    {
      kind: 'nhieu_dap_an',
      stem: 'Những hoạt động nào thuộc giai đoạn kỹ nghệ yêu cầu?',
      options: [
        { id: 'a', text: 'Phỏng vấn người dùng để thu thập yêu cầu', locked: false },
        { id: 'b', text: 'Viết kiểm thử đơn vị cho từng hàm', locked: false },
        { id: 'c', text: 'Thẩm định tính nhất quán của yêu cầu', locked: false },
        { id: 'd', text: 'Triển khai hệ thống lên máy chủ', locked: false },
      ],
      right: [],
      correct: ['a', 'c'],
      points: 1,
      difficulty: 'trung_binh',
      chapter: 'Kỹ nghệ yêu cầu',
    },
    {
      kind: 'keo_tha_dien',
      stem: 'Trong Scrum, [[1]] quản lý product backlog, còn [[2]] giúp nhóm gỡ vướng mắc.',
      options: [
        { id: 'i1', text: 'Product Owner', locked: false },
        { id: 'i2', text: 'Trưởng phòng', locked: false },
        { id: 'i3', text: 'Scrum Master', locked: false },
      ],
      right: [],
      correct: ['i1', 'i3'],
      points: 1,
      difficulty: 'trung_binh',
      chapter: 'Phát triển linh hoạt',
    },
    {
      kind: 'keo_tha_sap_xep',
      stem: 'Sắp xếp các giai đoạn của mô hình thác nước theo đúng thứ tự.',
      options: [
        { id: 'i1', text: 'Phân tích yêu cầu', locked: false },
        { id: 'i2', text: 'Thiết kế', locked: false },
        { id: 'i3', text: 'Cài đặt', locked: false },
        { id: 'i4', text: 'Kiểm thử', locked: false },
      ],
      right: [],
      correct: [],
      points: 1,
      difficulty: 'de',
      chapter: 'Quy trình phần mềm',
    },
    {
      kind: 'noi_cap',
      stem: 'Nối mỗi thuật ngữ với ý nghĩa của nó.',
      options: [
        { id: 'l1', text: 'SRS', locked: false },
        { id: 'l2', text: 'UML', locked: false },
        { id: 'l3', text: 'CI', locked: false },
      ],
      right: [
        { id: 'r1', text: 'Đặc tả yêu cầu phần mềm' },
        { id: 'r2', text: 'Ngôn ngữ mô hình hóa thống nhất' },
        { id: 'r3', text: 'Tích hợp liên tục' },
      ],
      correct: ['r1', 'r2', 'r3'],
      points: 1,
      difficulty: 'kho',
      chapter: 'Thuật ngữ',
    },
  ],
};

const MOCK_REPLY =
  'Đây là câu trả lời mẫu của trợ lý (chế độ thử, chưa cấu hình nhà cung cấp AI thật). ' +
  'Hãy nêu chủ đề, số câu, loại câu và độ khó để soạn bộ đề nháp.';

/**
 * What the mock does when asked to clean up a pasted text (US-48): it fixes the few mistakes
 * teachers make most often, line by line, so the button works in the demo without a real model.
 * - "a/ …", "(a) …", "a - …" → "A. …"
 * - "Đáp án đúng: B", "Đáp án là B", "ĐA: B", "Answer B" → "Đáp án: B"
 */
export function normalizeCommonMistakes(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      const choice = /^\(?([a-zA-Z])\s*(?:\/|\)|-|:)\s+(.*)$/.exec(trimmed);
      if (choice && !/^(?:đáp án|dap an|answer)/i.test(trimmed)) {
        return `${choice[1]!.toUpperCase()}. ${choice[2]}`;
      }
      // Only when letters of choices follow ("B", "A, C"), so "Đáp án là gì?" or "Answer the
      // following…" stay questions; longest wording first; "ĐA" only with its colon.
      const letters = '([A-Za-z](?:\\s*[,;]\\s*[A-Za-z])*)\\.?$';
      const answer =
        new RegExp(
          `^(?:đáp án đúng là|đáp án đúng|đáp án là|dap an dung|answer is|answer)(?:\\s*[:-]\\s*|\\s+)${letters}`,
          'i',
        ).exec(trimmed) ?? new RegExp(`^đa\\s*:\\s*${letters}`, 'i').exec(trimmed);
      if (answer) return `Đáp án: ${answer[1]}`;
      return line;
    })
    .join('\n');
}

/**
 * Answers without a network or a key (section 8.12), so development, tests and the demo work.
 * Asked for questions, it gives the fixed set above, as many as the last line asks for when it
 * says "N câu", cycling through the five kinds. Asked to clean up a text, it fixes the common
 * mistakes above.
 */
export class MockProvider implements AiProvider {
  readonly name = 'mock';

  async *chat(): AsyncIterable<string> {
    for (const word of MOCK_REPLY.split(/(?<= )/)) yield word;
  }

  async generateJson(messages: ChatMessage[], schema?: JsonSchemaSpec): Promise<unknown> {
    const request = messages.at(-1)?.content ?? '';
    if (schema?.name === 'normalized_text') {
      const text = /"""\n([\s\S]*)\n"""/.exec(request)?.[1] ?? '';
      return { text: normalizeCommonMistakes(text) };
    }
    const asked = /(\d+)\s*câu/i.exec(request);
    const count = Math.max(
      1,
      Math.min(Number(asked?.[1] ?? MOCK_QUESTION_SET.questions.length), MAX_AI_QUESTIONS),
    );
    // Only the kinds the request names ("kind = noi_cap"), when it names any.
    const kinds = new Set([...request.matchAll(/kind = (\w+)/g)].map((match) => match[1]));
    const named = MOCK_QUESTION_SET.questions.filter((question) => kinds.has(question.kind));
    const set = named.length > 0 ? named : MOCK_QUESTION_SET.questions;
    return {
      questions: Array.from({ length: count }, (_, index) => {
        const question = set[index % set.length]!;
        const round = Math.floor(index / set.length);
        // Each round gets its own stems, so the set is not full of duplicates.
        return round === 0 ? question : { ...question, stem: `${question.stem} (${round + 1})` };
      }),
    };
  }
}
