import {
  DATE_RANGE_MESSAGE,
  DEFAULT_SYSTEM_NAME,
  TERM_OUTSIDE_YEAR_MESSAGE,
  TERM_REOPEN_MESSAGE,
  YEAR_TOO_SHORT_MESSAGE,
  DEFAULT_TIMEZONE,
  type AcademicYear as AcademicYearDto,
  type CreateSubjectInput,
  type SchoolSettingsDto,
  type SchoolType,
  type Subject as SubjectDto,
  type Term as TermDto,
  type TermStatus,
} from '@app/shared';
import type { AuditLog } from '../common/audit';
import type { SessionUser } from '../common/authz';
import { AppError } from '../common/errors';
import { prismaErrorCode } from '../common/prisma';
import type {
  AcademicRepository,
  AcademicYear,
  PeriodData,
  Subject,
  TermWithYear,
} from './academic.repository';

export interface SchoolSettings {
  /** Null until an administrator (or the seed) has named the school. */
  schoolName: string | null;
  schoolType: SchoolType;
  systemName: string;
  timezone: string;
}

/** A period as it arrives from the API, after Zod: days are `YYYY-MM-DD`. */
interface PeriodInput {
  name: string;
  startDate: string;
  endDate: string;
}

/** School configuration, years, terms and subjects (Q2, section 8.2). */
export interface AcademicService {
  /** Always answers: a database that was never seeded behaves like a university. */
  getSchoolSettings(): Promise<SchoolSettings>;
  /** Saves the kind and name of the school and records the change in the audit log. */
  updateSchool(
    actor: SessionUser,
    input: { schoolName: string; schoolType: SchoolType },
  ): Promise<SchoolSettingsDto>;

  listYears(): Promise<AcademicYearDto[]>;
  createYear(input: PeriodInput): Promise<AcademicYearDto>;
  updateYear(id: string, input: Partial<PeriodInput>): Promise<AcademicYearDto>;
  deleteYear(id: string): Promise<void>;

  listTerms(): Promise<TermDto[]>;
  createTerm(input: PeriodInput & { academicYearId: string; status: TermStatus }): Promise<TermDto>;
  updateTerm(id: string, input: Partial<PeriodInput & { status: TermStatus }>): Promise<TermDto>;
  deleteTerm(id: string): Promise<void>;
  /**
   * For modules that add to a term (classes, exam sessions): 404 when the term does not exist,
   * 409 `TERM_CLOSED` when it has ended. A finished term stays readable (US-13).
   */
  assertTermOpen(termId: string): Promise<void>;

  listSubjects(): Promise<SubjectDto[]>;
  createSubject(input: Required<CreateSubjectInput>): Promise<SubjectDto>;
  updateSubject(id: string, input: Partial<CreateSubjectInput>): Promise<SubjectDto>;
  deleteSubject(id: string): Promise<void>;
}

/** A calendar day is stored as UTC midnight and travels as `YYYY-MM-DD`. */
const toIsoDay = (date: Date) => date.toISOString().slice(0, 10);
const fromIsoDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

const toYearDto = (year: AcademicYear): AcademicYearDto => ({
  id: year.id,
  name: year.name,
  startDate: toIsoDay(year.startDate),
  endDate: toIsoDay(year.endDate),
});

const toTermDto = (term: TermWithYear): TermDto => ({
  id: term.id,
  academicYearId: term.academicYearId,
  academicYearName: term.academicYear.name,
  name: term.name,
  startDate: toIsoDay(term.startDate),
  endDate: toIsoDay(term.endDate),
  status: term.status,
});

const toSubjectDto = (subject: Subject): SubjectDto => ({
  id: subject.id,
  code: subject.code,
  name: subject.name,
});

/** A 400 that points at one field, in the same shape as a failed Zod parse. */
function invalidField(path: string, message: string): AppError {
  return new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [
    { path, message },
  ]);
}

function notFound(what: string): AppError {
  return new AppError(404, 'NOT_FOUND', `Không tìm thấy ${what} này.`);
}

/**
 * Runs a write and turns the database's own refusals into answers the client can show:
 * a broken unique index becomes 409 on `duplicate.path`, a broken foreign key `foreignKey`,
 * and a row deleted meanwhile 404 on `missing`.
 */
async function guardWrite<T>(
  write: () => Promise<T>,
  rules: {
    duplicate?: { path: string; message: string };
    foreignKey?: AppError;
    missing?: string;
  },
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    const code = prismaErrorCode(error);
    if (code === 'P2002' && rules.duplicate) {
      const { path, message } = rules.duplicate;
      throw new AppError(409, 'CONFLICT', message, [{ path, message }]);
    }
    if (code === 'P2003' && rules.foreignKey) throw rules.foreignKey;
    if (code === 'P2025' && rules.missing) throw notFound(rules.missing);
    throw error;
  }
}

const inUse = (message: string) => new AppError(409, 'CONFLICT', message);

/** Turns the days of a period into dates, refusing one that ends before it starts. */
function toPeriod<T extends Partial<PeriodInput>>(
  input: T,
  stored?: { startDate: Date; endDate: Date },
): Omit<T, 'startDate' | 'endDate'> & Partial<Pick<PeriodData, 'startDate' | 'endDate'>> {
  const { startDate, endDate, ...rest } = input;
  const start = startDate ? fromIsoDay(startDate) : stored?.startDate;
  const end = endDate ? fromIsoDay(endDate) : stored?.endDate;
  if (start && end && end < start) throw invalidField('endDate', DATE_RANGE_MESSAGE);
  return {
    ...rest,
    ...(startDate && { startDate: start }),
    ...(endDate && { endDate: end }),
  };
}

/** A term may not start before or end after its year. */
function checkInsideYear(
  term: { startDate: Date; endDate: Date },
  year: { startDate: Date; endDate: Date },
): void {
  if (term.startDate < year.startDate) throw invalidField('startDate', TERM_OUTSIDE_YEAR_MESSAGE);
  if (term.endDate > year.endDate) throw invalidField('endDate', TERM_OUTSIDE_YEAR_MESSAGE);
}

const YEAR_DUPLICATE = { path: 'name', message: 'Đã có năm học tên này.' };
const TERM_DUPLICATE = { path: 'name', message: 'Năm học này đã có kì học tên này.' };
const SUBJECT_DUPLICATE = { path: 'code', message: 'Đã có môn học mã này.' };

export function createAcademicService(deps: {
  repository: AcademicRepository;
  audit: AuditLog;
}): AcademicService {
  const { repository, audit } = deps;

  async function existingYear(id: string) {
    const year = await repository.findYear(id);
    if (!year) throw notFound('năm học');
    return year;
  }
  async function existingTerm(id: string) {
    const term = await repository.findTerm(id);
    if (!term) throw notFound('kì học');
    return term;
  }
  async function existingSubject(id: string) {
    const subject = await repository.findSubject(id);
    if (!subject) throw notFound('môn học');
    return subject;
  }

  async function getSchoolSettings(): Promise<SchoolSettings> {
    const config = await repository.findSchoolConfig();
    return {
      schoolName: config?.schoolName ?? null,
      schoolType: config?.schoolType ?? 'dai_hoc',
      systemName: config?.systemName ?? DEFAULT_SYSTEM_NAME,
      timezone: config?.timezone ?? DEFAULT_TIMEZONE,
    };
  }

  return {
    getSchoolSettings,

    async updateSchool(actor, input) {
      const to = { schoolType: input.schoolType, schoolName: input.schoolName };
      // Read, compare and write in one transaction with the row locked, so two saves at the
      // same time cannot both log the same "before" value.
      await repository.transaction(async (db) => {
        const current = await repository.lockSchoolConfig(db);
        const from = {
          schoolType: current?.schoolType ?? 'dai_hoc',
          schoolName: current?.schoolName ?? null,
        };
        if (from.schoolType === to.schoolType && from.schoolName === to.schoolName) return;
        await repository.saveSchoolConfig(to, db);
        await audit.record(
          { actorId: actor.id, action: 'school.update', entity: 'school', details: { from, to } },
          db,
        );
      });
      return to;
    },

    async listYears() {
      return (await repository.listYears()).map(toYearDto);
    },
    async createYear(input) {
      const data = toPeriod(input) as PeriodData;
      return toYearDto(
        await guardWrite(() => repository.createYear(data), { duplicate: YEAR_DUPLICATE }),
      );
    },
    async updateYear(id, input) {
      const data = toPeriod(input, await existingYear(id));
      // The year must still cover every one of its terms.
      const span = await repository.termSpan(id);
      if (data.startDate && span.startDate && data.startDate > span.startDate) {
        throw invalidField('startDate', YEAR_TOO_SHORT_MESSAGE);
      }
      if (data.endDate && span.endDate && data.endDate < span.endDate) {
        throw invalidField('endDate', YEAR_TOO_SHORT_MESSAGE);
      }
      return toYearDto(
        await guardWrite(() => repository.updateYear(id, data), {
          duplicate: YEAR_DUPLICATE,
          missing: 'năm học',
        }),
      );
    },
    async deleteYear(id) {
      await existingYear(id);
      await guardWrite(() => repository.deleteYear(id), {
        foreignKey: inUse('Năm học này còn kì học, hãy xóa các kì học trước.'),
        missing: 'năm học',
      });
    },

    async listTerms() {
      return (await repository.listTerms()).map(toTermDto);
    },
    async createTerm(input) {
      const data = toPeriod(input) as PeriodData & { academicYearId: string; status: TermStatus };
      const year = await repository.findYear(input.academicYearId);
      if (!year) throw invalidField('academicYearId', 'Năm học không tồn tại.');
      checkInsideYear(data, year);
      return toTermDto(
        await guardWrite(() => repository.createTerm(data), {
          duplicate: TERM_DUPLICATE,
          foreignKey: invalidField('academicYearId', 'Năm học không tồn tại.'),
        }),
      );
    },
    async updateTerm(id, input) {
      const stored = await existingTerm(id);
      if (stored.status === 'da_ket_thuc' && input.status === 'dang_hoc') {
        throw invalidField('status', TERM_REOPEN_MESSAGE);
      }
      const data = toPeriod(input, stored);
      checkInsideYear(
        {
          startDate: data.startDate ?? stored.startDate,
          endDate: data.endDate ?? stored.endDate,
        },
        stored.academicYear,
      );
      return toTermDto(
        await guardWrite(() => repository.updateTerm(id, data), {
          duplicate: TERM_DUPLICATE,
          missing: 'kì học',
        }),
      );
    },
    async assertTermOpen(termId) {
      if ((await existingTerm(termId)).status === 'da_ket_thuc') {
        throw new AppError(
          409,
          'TERM_CLOSED',
          'Kì học này đã kết thúc: chỉ xem được, không tạo lớp hay giao bài mới.',
        );
      }
    },
    async deleteTerm(id) {
      await existingTerm(id);
      await guardWrite(() => repository.deleteTerm(id), {
        foreignKey: inUse('Kì học này đã có lớp học, không xóa được.'),
        missing: 'kì học',
      });
    },

    async listSubjects() {
      return (await repository.listSubjects()).map(toSubjectDto);
    },
    async createSubject(input) {
      return toSubjectDto(
        await guardWrite(() => repository.createSubject(input), { duplicate: SUBJECT_DUPLICATE }),
      );
    },
    async updateSubject(id, input) {
      await existingSubject(id);
      return toSubjectDto(
        await guardWrite(() => repository.updateSubject(id, input), {
          duplicate: SUBJECT_DUPLICATE,
          missing: 'môn học',
        }),
      );
    },
    async deleteSubject(id) {
      await existingSubject(id);
      await guardWrite(() => repository.deleteSubject(id), {
        foreignKey: inUse('Môn học này đã có lớp, câu hỏi hoặc đề thi, không xóa được.'),
        missing: 'môn học',
      });
    },
  };
}
