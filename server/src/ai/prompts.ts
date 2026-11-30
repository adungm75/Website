import type { GenerateQuestionsInput, SheetKind } from '@app/shared';

/**
 * The prompts of the assistant (section 8.12). They hold only what the teacher typed: never a
 * learner's name, code or answers (US-46, criterion 5).
 */

export const SYSTEM_PROMPT = [
  'Bạn là trợ lý soạn đề trắc nghiệm cho giảng viên và giáo viên Việt Nam.',
  'Viết tiếng Việt chuẩn, có dấu, ngắn gọn và chính xác về kiến thức.',
  'Mỗi câu chỉ có một cách hiểu; đáp án đúng phải rõ ràng, các phương án nhiễu hợp lý.',
  'Không dùng "tất cả các đáp án trên" hay "cả A và B" trừ khi khóa vị trí lựa chọn đó (locked = true).',
  'Không bịa số liệu, tên người hay trích dẫn.',
].join('\n');

/** The assistant in conversation (G5): theory, explanations, ideas for questions. */
export const CHAT_PROMPT = [
  'Bạn là trợ lý của giảng viên và giáo viên Việt Nam khi soạn đề kiểm tra.',
  'Trả lời bằng tiếng Việt chuẩn, ngắn gọn, chính xác; không bịa số liệu hay trích dẫn.',
  'Khi được hỏi về đề, có thể gợi ý câu hỏi; để có bộ đề nháp, nhắc người dùng dùng mục "Soạn bộ đề".',
].join('\n');

/** Turns of a conversation sent back to the model with each new message, at most. */
export const CHAT_HISTORY = 20;

const KIND_NAMES: Record<SheetKind, string> = {
  mot_dap_an: 'một đáp án (kind = mot_dap_an)',
  nhieu_dap_an: 'nhiều đáp án (kind = nhieu_dap_an)',
  keo_tha_dien: 'kéo thả điền chỗ trống (kind = keo_tha_dien)',
  keo_tha_sap_xep: 'kéo thả sắp xếp (kind = keo_tha_sap_xep)',
  noi_cap: 'nối cặp (kind = noi_cap)',
};

const DIFFICULTY_NAMES = { de: 'dễ', trung_binh: 'trung bình', kho: 'khó' } as const;

/** How each field of the answer is filled, kind by kind. */
const SHAPE = [
  'Trả về JSON đúng schema: { "questions": [...] }. Với mỗi câu:',
  '- mot_dap_an, nhieu_dap_an: options là các lựa chọn (id "a", "b", "c"…), correct là id các lựa chọn đúng (mot_dap_an đúng 1 id), right là [].',
  '- keo_tha_dien: stem đánh dấu chỗ trống [[1]], [[2]]…; options là các thẻ (id "i1", "i2"…, nên có thẻ nhiễu); correct[k] là id thẻ của chỗ trống k+1; right là [].',
  '- keo_tha_sap_xep: options là các thẻ theo ĐÚNG thứ tự; correct là []; right là [].',
  '- noi_cap: options là cột trái (id "l1", "l2"…), right là cột phải (id "r1", "r2"…); correct[k] là id mục phải nối với mục trái thứ k+1.',
  '- points là số dương (mặc định 1); locked là false trừ lựa chọn cần giữ vị trí; chapter là tên chương ngắn hoặc chuỗi rỗng.',
].join('\n');

/** The request of `POST /api/ai/generate`, as the user turn of the conversation. */
export function generatePrompt(input: GenerateQuestionsInput): string {
  const lines = [
    `Soạn ${input.count} câu hỏi về chủ đề: ${input.topic}.`,
    `Loại câu: ${input.kinds.map((kind) => KIND_NAMES[kind]).join('; ')}.`,
    input.difficulty
      ? `Độ khó: ${DIFFICULTY_NAMES[input.difficulty]} (difficulty = ${input.difficulty}).`
      : 'Độ khó: trộn dễ, trung bình, khó.',
    SHAPE,
  ];
  if (input.material?.trim()) {
    lines.push('Chỉ dựa vào tài liệu sau:', '"""', input.material.trim(), '"""');
  }
  return lines.join('\n');
}

/** "Tạo lại câu này": one question of the same kind, different from the one it replaces. */
export function regeneratePrompt(input: GenerateQuestionsInput, replaced: string): string {
  return [
    generatePrompt(input),
    'Câu mới phải khác hẳn câu sau (không chỉ đổi cách diễn đạt):',
    '"""',
    replaced,
    '"""',
  ].join('\n');
}

/** "Nhờ AI chuẩn hóa" (US-48): pasted questions rewritten in the convention of section 8.11. */
export const NORMALIZE_PROMPT = [
  'Bạn chuyển đề trắc nghiệm do giảng viên dán vào sang đúng quy ước sau, KHÔNG đổi nội dung kiến thức:',
  '- Mỗi câu cách nhau một dòng trống; dòng đầu là nội dung câu, có thể bắt đầu bằng "Câu n."',
  '- Mỗi lựa chọn một dòng, bắt đầu bằng "A.", "B.", "C."… theo đúng thứ tự.',
  '- Sau các lựa chọn là dòng "Đáp án: B" (nhiều đáp án: "Đáp án: A, C").',
  '- Giữ các dòng "Điểm:", "Chương:", "Độ khó:" nếu có; giữ "(cố định)" ở cuối lựa chọn nếu có.',
  '- Không thêm câu, không bỏ câu, không tự đoán đáp án khi văn bản không cho biết: khi đó để dòng "Đáp án:" trống.',
  'Trả về JSON { "text": "<toàn bộ văn bản đã chuẩn hóa>" }.',
].join('\n');

export function normalizePrompt(text: string, problems: string[]): string {
  return [
    'Các lỗi bộ đọc đã thấy:',
    ...problems.slice(0, 30).map((problem) => `- ${problem}`),
    'Văn bản cần chuẩn hóa:',
    '"""',
    text,
    '"""',
  ].join('\n');
}

/** Said again when the first answer broke the schema or the rules (tried once more). */
export function retryPrompt(problems: string[]): string {
  return [
    'Kết quả trên chưa hợp lệ:',
    ...problems.slice(0, 10).map((problem) => `- ${problem}`),
    'Hãy trả lại toàn bộ bộ câu hỏi, đã sửa, đúng schema.',
  ].join('\n');
}
