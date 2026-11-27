import type { SchoolType, TermStatus } from '@app/shared';
import type { PrismaClient } from '../common/prisma';
import type { AcademicYear, Prisma, SchoolConfig, Subject, Term } from '../generated/prisma/client';

export type { AcademicYear, SchoolConfig, Subject, Term };
export type TermWithYear = Term & { academicYear: AcademicYear };

export interface PeriodData {
  name: string;
  startDate: Date;
  endDate: Date;
}

export interface AcademicRepository {
  /** The single CAU_HINH_TRUONG row, or null before the first seed. */
  findSchoolConfig(): Promise<SchoolConfig | null>;
  /** Reads the CAU_HINH_TRUONG row inside `db` and locks it until the transaction ends. */
  lockSchoolConfig(
    db: Prisma.TransactionClient,
  ): Promise<{ schoolName: string; schoolType: SchoolType } | null>;
  saveSchoolConfig(
    data: { schoolName: string; schoolType: SchoolType },
    db?: Pick<Prisma.TransactionClient, 'schoolConfig'>,
  ): Promise<SchoolConfig>;
  /** Runs `work` in one database transaction; everything it writes is kept or dropped together. */
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;

  listYears(): Promise<AcademicYear[]>;
  findYear(id: string): Promise<AcademicYear | null>;
  createYear(data: PeriodData): Promise<AcademicYear>;
  updateYear(id: string, data: Partial<PeriodData>): Promise<AcademicYear>;
  deleteYear(id: string): Promise<void>;

  /** Earliest start and latest end of the terms of a year; nulls when it has none. */
  termSpan(academicYearId: string): Promise<{ startDate: Date | null; endDate: Date | null }>;
  /** Newest first. */
  listTerms(): Promise<TermWithYear[]>;
  findTerm(id: string): Promise<TermWithYear | null>;
  createTerm(
    data: PeriodData & { academicYearId: string; status: TermStatus },
  ): Promise<TermWithYear>;
  updateTerm(id: string, data: Partial<PeriodData & { status: TermStatus }>): Promise<TermWithYear>;
  deleteTerm(id: string): Promise<void>;

  /** Ordered by code. */
  listSubjects(): Promise<Subject[]>;
  findSubject(id: string): Promise<Subject | null>;
  createSubject(data: { code: string; name: string }): Promise<Subject>;
  updateSubject(id: string, data: Partial<{ code: string; name: string }>): Promise<Subject>;
  deleteSubject(id: string): Promise<void>;
}

const withYear = { academicYear: true } as const;

export function createAcademicRepository(prisma: PrismaClient): AcademicRepository {
  return {
    findSchoolConfig() {
      return prisma.schoolConfig.findUnique({ where: { id: 'default' } });
    },
    async lockSchoolConfig(db) {
      const rows = await db.$queryRaw<{ schoolName: string; schoolType: SchoolType }[]>`
        SELECT ten_truong AS schoolName, loai_truong AS schoolType
        FROM cau_hinh_truong WHERE id = 'default' FOR UPDATE`;
      return rows[0] ?? null;
    },
    saveSchoolConfig(data, db = prisma) {
      return db.schoolConfig.upsert({
        where: { id: 'default' },
        create: { id: 'default', ...data },
        update: data,
      });
    },
    transaction: (work) => prisma.$transaction(work),

    listYears: () =>
      prisma.academicYear.findMany({ orderBy: [{ startDate: 'desc' }, { id: 'asc' }] }),
    findYear: (id) => prisma.academicYear.findUnique({ where: { id } }),
    createYear: (data) => prisma.academicYear.create({ data }),
    updateYear: (id, data) => prisma.academicYear.update({ where: { id }, data }),
    async deleteYear(id) {
      await prisma.academicYear.delete({ where: { id } });
    },

    async termSpan(academicYearId) {
      const span = await prisma.term.aggregate({
        where: { academicYearId },
        _min: { startDate: true },
        _max: { endDate: true },
      });
      return { startDate: span._min.startDate, endDate: span._max.endDate };
    },
    listTerms: () =>
      prisma.term.findMany({
        include: withYear,
        orderBy: [{ startDate: 'desc' }, { id: 'asc' }],
      }),
    findTerm: (id) => prisma.term.findUnique({ where: { id }, include: withYear }),
    createTerm: (data) => prisma.term.create({ data, include: withYear }),
    updateTerm: (id, data) => prisma.term.update({ where: { id }, data, include: withYear }),
    async deleteTerm(id) {
      await prisma.term.delete({ where: { id } });
    },

    listSubjects: () => prisma.subject.findMany({ orderBy: { code: 'asc' } }),
    findSubject: (id) => prisma.subject.findUnique({ where: { id } }),
    createSubject: (data) => prisma.subject.create({ data }),
    updateSubject: (id, data) => prisma.subject.update({ where: { id }, data }),
    async deleteSubject(id) {
      await prisma.subject.delete({ where: { id } });
    },
  };
}
