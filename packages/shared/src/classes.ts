import { z } from 'zod';

/** Characters of a join code: no 0/O or 1/I, which people mix up when reading one aloud. */
export const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const JOIN_CODE_LENGTH = 8;

/** Wrong join codes a learner may try before a pause (guessing a class must not pay off). */
export const MAX_FAILED_JOINS = 10;
export const FAILED_JOIN_WINDOW_MINUTES = 15;

const className = z
  .string()
  .trim()
  .min(1, 'Vui lòng nhập tên lớp.')
  .max(150, 'Tên lớp dài tối đa 150 ký tự.');

/** `POST /api/classes` */
export const createClassSchema = z.object({
  termId: z.string().min(1, 'Vui lòng chọn kì học.'),
  subjectId: z.string().min(1, 'Vui lòng chọn môn học.'),
  name: className,
  teacherId: z.string().min(1).optional(),
});
export type CreateClassInput = z.input<typeof createClassSchema>;

/** `PATCH /api/classes/:id`: a class stays in the term it was created in. */
export const updateClassSchema = createClassSchema
  .omit({ termId: true, teacherId: true })
  .partial();
export type UpdateClassInput = z.input<typeof updateClassSchema>;

/** `GET /api/classes?termId=` */
export const classQuerySchema = z.object({ termId: z.string().min(1) });

/** `POST /api/classes/join`: what people type, in any case and with stray spaces. */
export const joinClassSchema = z.object({
  code: z
    .string()
    .transform((value) => value.replace(/\s+/g, '').toUpperCase())
    .pipe(z.string().min(1, 'Vui lòng nhập mã tham gia.').max(20, 'Mã tham gia không đúng.')),
});
export type JoinClassInput = z.input<typeof joinClassSchema>;

const subjectRef = z.object({ id: z.string(), code: z.string(), name: z.string() });

/** One class as its teacher sees it. */
export const classSummarySchema = z.object({
  /** Has exam sessions: only an administrator may delete it. */
  used: z.boolean().optional(),
  id: z.string(),
  termId: z.string(),
  name: z.string(),
  subject: subjectRef,
  teacher: z.object({ id: z.string(), name: z.string() }),
  joinCode: z.string(),
  memberCount: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type ClassSummary = z.infer<typeof classSummarySchema>;

export const classMemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  code: z.string().nullable(),
  homeClass: z.string().nullable(),
  addedAt: z.iso.datetime(),
  /** Created from a class list; nobody has signed in to it yet. */
  pending: z.boolean(),
});
export type ClassMember = z.infer<typeof classMemberSchema>;

/** `GET /api/classes/:id` */
export const classDetailSchema = classSummarySchema.extend({
  members: z.array(classMemberSchema),
});
export type ClassDetail = z.infer<typeof classDetailSchema>;

/** One row of `GET /api/me/classes`: no join code, no other members. */
export const learnerClassSchema = z.object({
  id: z.string(),
  termId: z.string(),
  termName: z.string(),
  name: z.string(),
  subject: subjectRef,
  teacherName: z.string(),
});
export type LearnerClass = z.infer<typeof learnerClassSchema>;

/** Rows of a class list read at most; a class is far smaller, a whole school is not. */
export const MAX_ROSTER_ROWS = 1000;
/** Largest class list file accepted, in bytes. */
export const MAX_ROSTER_FILE_BYTES = 2 * 1024 * 1024;
export const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** A row of the file that was not imported, numbered as Excel numbers it. */
export const rosterRowErrorSchema = z.object({ row: z.number().int(), message: z.string() });
export type RosterRowError = z.infer<typeof rosterRowErrorSchema>;

/** `POST /api/classes/:id/members/import`: what happened to the rows of the file. */
export const rosterImportResultSchema = z.object({
  /** Existing accounts that joined the class. */
  added: z.number().int(),
  /** Accounts waiting for activation, created for people who have none yet. */
  created: z.number().int(),
  alreadyMembers: z.number().int(),
  errors: z.array(rosterRowErrorSchema),
});
export type RosterImportResult = z.infer<typeof rosterImportResultSchema>;

/** `POST /api/classes/:id/members/home-class` */
export const addHomeClassSchema = z.object({
  homeClass: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập lớp gốc.')
    .max(50, 'Lớp gốc dài tối đa 50 ký tự.'),
});
export type AddHomeClassInput = z.input<typeof addHomeClassSchema>;

export const homeClassResultSchema = z.object({
  added: z.number().int(),
  alreadyMembers: z.number().int(),
});
export type HomeClassResult = z.infer<typeof homeClassResultSchema>;
