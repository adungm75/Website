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

/** CAU_HINH_TRUONG, NAM_HOC, HOC_KY and MON_HOC in MySQL through Prisma. */
export class PrismaAcademicRepository implements AcademicRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findSchoolConfig(): Promise<SchoolConfig | null> {
    return this.prisma.schoolConfig.findUnique({ where: { id: 'default' } });
  }

  async lockSchoolConfig(
    db: Prisma.TransactionClient,
  ): Promise<{ schoolName: string; schoolType: SchoolType } | null> {
    const rows = await db.$queryRaw<{ schoolName: string; schoolType: SchoolType }[]>`
      SELECT ten_truong AS schoolName, loai_truong AS schoolType
      FROM cau_hinh_truong WHERE id = 'default' FOR UPDATE`;
    return rows[0] ?? null;
  }

  saveSchoolConfig(
    data: { schoolName: string; schoolType: SchoolType },
    db: Pick<Prisma.TransactionClient, 'schoolConfig'> = this.prisma,
  ): Promise<SchoolConfig> {
    return db.schoolConfig.upsert({
      where: { id: 'default' },
      create: { id: 'default', ...data },
      update: data,
    });
  }

  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }

  listYears(): Promise<AcademicYear[]> {
    return this.prisma.academicYear.findMany({ orderBy: [{ startDate: 'desc' }, { id: 'asc' }] });
  }

  findYear(id: string): Promise<AcademicYear | null> {
    return this.prisma.academicYear.findUnique({ where: { id } });
  }

  createYear(data: PeriodData): Promise<AcademicYear> {
    return this.prisma.academicYear.create({ data });
  }

  updateYear(id: string, data: Partial<PeriodData>): Promise<AcademicYear> {
    return this.prisma.academicYear.update({ where: { id }, data });
  }

  async deleteYear(id: string): Promise<void> {
    await this.prisma.academicYear.delete({ where: { id } });
  }

  async termSpan(
    academicYearId: string,
  ): Promise<{ startDate: Date | null; endDate: Date | null }> {
    const span = await this.prisma.term.aggregate({
      where: { academicYearId },
      _min: { startDate: true },
      _max: { endDate: true },
    });
    return { startDate: span._min.startDate, endDate: span._max.endDate };
  }

  listTerms(): Promise<TermWithYear[]> {
    return this.prisma.term.findMany({
      include: withYear,
      orderBy: [{ startDate: 'desc' }, { id: 'asc' }],
    });
  }

  findTerm(id: string): Promise<TermWithYear | null> {
    return this.prisma.term.findUnique({ where: { id }, include: withYear });
  }

  createTerm(
    data: PeriodData & { academicYearId: string; status: TermStatus },
  ): Promise<TermWithYear> {
    return this.prisma.term.create({ data, include: withYear });
  }

  updateTerm(
    id: string,
    data: Partial<PeriodData & { status: TermStatus }>,
  ): Promise<TermWithYear> {
    return this.prisma.term.update({ where: { id }, data, include: withYear });
  }

  async deleteTerm(id: string): Promise<void> {
    await this.prisma.term.delete({ where: { id } });
  }

  listSubjects(): Promise<Subject[]> {
    return this.prisma.subject.findMany({ orderBy: { code: 'asc' } });
  }

  findSubject(id: string): Promise<Subject | null> {
    return this.prisma.subject.findUnique({ where: { id } });
  }

  createSubject(data: { code: string; name: string }): Promise<Subject> {
    return this.prisma.subject.create({ data });
  }

  updateSubject(id: string, data: Partial<{ code: string; name: string }>): Promise<Subject> {
    return this.prisma.subject.update({ where: { id }, data });
  }

  async deleteSubject(id: string): Promise<void> {
    await this.prisma.subject.delete({ where: { id } });
  }
}
