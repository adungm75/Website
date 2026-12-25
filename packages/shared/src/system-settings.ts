import { z } from 'zod';
import { proctoringSettingsSchema } from './sessions';

/**
 * Q3 (US-51): what a new session starts from for proctoring (`CAU_HINH_GIAM_SAT`), thresholds
 * included. Every field is required: `PATCH` sends the whole form.
 */
export const proctoringDefaultsSchema = proctoringSettingsSchema;
export type ProctoringDefaults = z.infer<typeof proctoringDefaultsSchema>;

export const AI_PROVIDER_NAMES = ['mock', 'groq', 'openrouter', 'ollama'] as const;
export type AiProviderName = (typeof AI_PROVIDER_NAMES)[number];

export const AI_PROVIDER_LABELS: Record<AiProviderName, string> = {
  mock: 'Chế độ thử (không gọi AI thật)',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  ollama: 'Ollama (máy chủ riêng)',
};

/** `PATCH /api/admin/ai-settings` */
export const aiSettingsSchema = z.object({
  provider: z.enum(AI_PROVIDER_NAMES),
  dailyLimit: z
    .number({ error: 'Hạn mức phải là một số.' })
    .int('Hạn mức phải là số nguyên.')
    .min(0, 'Hạn mức không được âm.')
    .max(1000, 'Hạn mức tối đa 1000 lượt mỗi ngày.'),
});
export type AiSettingsInput = z.infer<typeof aiSettingsSchema>;

/** `GET /api/admin/ai-settings`: the choice, and the providers whose keys the server has. */
export interface AiSettingsView extends AiSettingsInput {
  available: AiProviderName[];
}

/** What each audited table is called on Q3. */
export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  session: 'Ca thi',
  violation: 'Vi phạm',
  attempt: 'Bài thi',
  user: 'Người dùng',
  school: 'Cấu hình trường',
  cau_hinh_giam_sat: 'Cấu hình hệ thống',
  question: 'Câu hỏi',
};

/** What each audited action is called on Q3 (section 8.14). */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'session.create': 'Tạo ca thi',
  'session.update': 'Sửa lịch ca thi',
  'session.cancel': 'Hủy ca thi',
  'violation.dismiss': 'Gỡ vi phạm',
  'attempt.reopen': 'Mở lại bài',
  'attempt.extra_time': 'Cộng thêm phút',
  'user.role.change': 'Đổi vai trò',
  'school.update': 'Đổi cấu hình trường',
  'settings.proctoring': 'Đổi mặc định giám sát',
  'settings.ai': 'Đổi cấu hình AI',
  'question.delete': 'Xóa câu hỏi',
  'session.delete': 'Xóa ca thi',
  'class.delete': 'Xóa lớp',
  'exam.delete': 'Xóa đề thi',
  'user.delete': 'Xóa người dùng',
};

/** `GET /api/admin/audit-log` */
export const auditQuerySchema = z.object({
  /** Part of the actor's name or e-mail. */
  actor: z.string().trim().max(100).optional(),
  action: z.string().max(50).optional(),
  /** Inclusive, as instants (the page turns school days into them). */
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type AuditQuery = z.input<typeof auditQuerySchema>;

export const AUDIT_PAGE_SIZE = 50;

export interface AuditEntryView {
  id: string;
  at: string;
  actor: { id: string; name: string; email: string | null } | null;
  action: string;
  entity: string;
  entityId: string | null;
  details: unknown;
}

export interface AuditPage {
  items: AuditEntryView[];
  total: number;
  page: number;
  pageSize: number;
}
