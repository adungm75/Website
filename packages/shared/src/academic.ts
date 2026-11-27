import { z } from 'zod';
import { isoDateSchema } from './auth';
import { schoolTypeSchema } from './constants';

/** `GET /api/admin/school`: what the administrator edits on Q2. */
export const schoolSettingsSchema = z.object({
  /** Null until an administrator (or the seed) has named the school. */
  schoolName: z.string().nullable(),
  schoolType: schoolTypeSchema,
});
export type SchoolSettingsDto = z.infer<typeof schoolSettingsSchema>;

/** `PATCH /api/admin/school`: Q2 always sends both fields. */
export const updateSchoolSchema = z.object({
  schoolName: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập tên trường.')
    .max(150, 'Tên trường dài tối đa 150 ký tự.'),
  schoolType: schoolTypeSchema,
});
export type UpdateSchoolInput = z.input<typeof updateSchoolSchema>;

export const TERM_STATUSES = ['dang_hoc', 'da_ket_thuc'] as const;
export const termStatusSchema = z.enum(TERM_STATUSES);
export type TermStatus = z.infer<typeof termStatusSchema>;

/** Shown on `endDate` whenever a year or term would end before it starts. */
export const DATE_RANGE_MESSAGE = 'Ngày kết thúc không được trước ngày bắt đầu.';
/** Shown on the date of a term that lies outside its year. */
export const TERM_OUTSIDE_YEAR_MESSAGE = 'Kì học phải nằm trong khoảng ngày của năm học.';
/** Shown on the date of a year that would leave one of its terms outside. */
export const YEAR_TOO_SHORT_MESSAGE = 'Năm học phải bao trọn các kì học của nó.';
/** A finished term is read-only for good (section 8.2). */
export const TERM_REOPEN_MESSAGE = 'Kì học đã kết thúc không mở lại được.';

const periodName = (what: string) =>
  z
    .string()
    .trim()
    .min(1, `Vui lòng nhập tên ${what}.`)
    .max(50, `Tên ${what} dài tối đa 50 ký tự.`);

const period = {
  startDate: isoDateSchema,
  endDate: isoDateSchema,
};

/** NAM_HOC */
export const academicYearSchema = z.object({
  id: z.string(),
  name: z.string(),
  ...period,
});
export type AcademicYear = z.infer<typeof academicYearSchema>;

export const createYearSchema = z.object({ name: periodName('năm học'), ...period });
export type CreateYearInput = z.input<typeof createYearSchema>;
export const updateYearSchema = createYearSchema.partial();
export type UpdateYearInput = z.input<typeof updateYearSchema>;

/** HOC_KY, with the name of its year so a picker can show "Học kì 1 · 2026–2027". */
export const termSchema = z.object({
  id: z.string(),
  academicYearId: z.string(),
  academicYearName: z.string(),
  name: z.string(),
  ...period,
  status: termStatusSchema,
});
export type Term = z.infer<typeof termSchema>;

export const createTermSchema = z.object({
  academicYearId: z.string().min(1, 'Vui lòng chọn năm học.'),
  name: periodName('kì học'),
  ...period,
  status: termStatusSchema.default('dang_hoc'),
});
export type CreateTermInput = z.input<typeof createTermSchema>;
/** A term stays in the year it was created in. */
export const updateTermSchema = createTermSchema.omit({ academicYearId: true }).partial();
export type UpdateTermInput = z.input<typeof updateTermSchema>;

/** MON_HOC */
export const subjectSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
});
export type Subject = z.infer<typeof subjectSchema>;

export const createSubjectSchema = z.object({
  /** Stored in upper case so `cnpm` and `CNPM` are the same subject. */
  code: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập mã môn.')
    .max(20, 'Mã môn dài tối đa 20 ký tự.')
    .regex(
      /^[A-Za-z0-9._-]+$/,
      'Mã môn chỉ gồm chữ không dấu, số, dấu chấm, gạch ngang, gạch dưới.',
    )
    .toUpperCase(),
  name: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập tên môn.')
    .max(150, 'Tên môn dài tối đa 150 ký tự.'),
});
export type CreateSubjectInput = z.input<typeof createSubjectSchema>;
export const updateSubjectSchema = createSubjectSchema.partial();
export type UpdateSubjectInput = z.input<typeof updateSubjectSchema>;
