import { prismaErrorCode, type PrismaClient } from '../common/prisma';
import type { Classroom, Prisma, Subject } from '../generated/prisma/client';

const withRefs = {
  subject: true,
  teacher: { select: { id: true, name: true } },
  _count: { select: { members: true, examSessions: true } },
} as const;

export type ClassWithRefs = Classroom & {
  subject: Subject;
  teacher: { id: string; name: string };
  _count: { members: number; examSessions: number };
};

export type ClassWithTerm = Classroom & {
  subject: Subject;
  teacher: { id: string; name: string };
  term: { name: string; academicYear: { name: string } };
};

export interface MemberRow {
  addedAt: Date;
  learner: {
    id: string;
    name: string;
    email: string | null;
    code: string | null;
    homeClass: string | null;
    _count: { accounts: number };
  };
}

const withTerm = {
  subject: true,
  teacher: { select: { id: true, name: true } },
  term: { select: { name: true, academicYear: { select: { name: true } } } },
} as const;

/** LOP_HOC and THANH_VIEN_LOP. */
export interface ClassesRepository {
  teachers(): Promise<{ id: string; name: string; code: string | null }[]>;
  /** Classes of a term, of one teacher or (teacherId null) of everyone. */
  listInTerm(termId: string, teacherId: string | null): Promise<ClassWithRefs[]>;
  findById(id: string): Promise<ClassWithRefs | null>;
  findByJoinCode(joinCode: string): Promise<ClassWithTerm | null>;
  listMembers(classroomId: string): Promise<MemberRow[]>;
  /** The name of one learner while a member of the class, or null. */
  memberName(classroomId: string, learnerId: string): Promise<string | null>;
  create(data: {
    termId: string;
    subjectId: string;
    teacherId: string;
    name: string;
    joinCode: string;
    createdAt: Date;
  }): Promise<ClassWithRefs>;
  update(id: string, data: { name?: string; subjectId?: string }): Promise<ClassWithRefs>;
  delete(id: string, db?: Prisma.TransactionClient): Promise<void>;
  /** Holds an exclusive lock on the class until the transaction ends. */
  lock(id: string, db: Prisma.TransactionClient): Promise<void>;
  /** Hands every class of one teacher to another. */
  reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void>;
  isMember(classroomId: string, learnerId: string): Promise<boolean>;
  /** Adds the learner unless already a member. @returns true when the learner was added. */
  addMember(classroomId: string, learnerId: string, addedAt: Date): Promise<boolean>;
  /** @returns false when the learner was not a member. */
  removeMember(classroomId: string, learnerId: string): Promise<boolean>;
  /** Classes a learner belongs to, newest term first. */
  listForLearner(learnerId: string): Promise<ClassWithTerm[]>;
}

type NewClass = Parameters<ClassesRepository['create']>[0];

/** LOP_HOC and THANH_VIEN_LOP in MySQL through Prisma. */
export class PrismaClassesRepository implements ClassesRepository {
  constructor(private readonly prisma: PrismaClient) {}
  teachers() {
    return this.prisma.user.findMany({
      where: { role: 'nguoi_day' },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    });
  }

  listInTerm(termId: string, teacherId: string | null): Promise<ClassWithRefs[]> {
    return this.prisma.classroom.findMany({
      where: { termId, ...(teacherId && { teacherId }) },
      include: withRefs,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  findById(id: string): Promise<ClassWithRefs | null> {
    return this.prisma.classroom.findUnique({ where: { id }, include: withRefs });
  }

  findByJoinCode(joinCode: string): Promise<ClassWithTerm | null> {
    return this.prisma.classroom.findUnique({
      where: { joinCode },
      include: withTerm,
    });
  }

  listMembers(classroomId: string): Promise<MemberRow[]> {
    return this.prisma.classroomMember.findMany({
      where: { classroomId },
      select: {
        addedAt: true,
        learner: {
          select: {
            id: true,
            name: true,
            email: true,
            code: true,
            homeClass: true,
            // No account to sign in with: a row from a class list nobody has claimed yet.
            _count: { select: { accounts: true } },
          },
        },
      },
      orderBy: [{ learner: { name: 'asc' } }, { learnerId: 'asc' }],
    });
  }

  create(data: NewClass): Promise<ClassWithRefs> {
    return this.prisma.classroom.create({ data, include: withRefs });
  }

  update(id: string, data: { name?: string; subjectId?: string }): Promise<ClassWithRefs> {
    return this.prisma.classroom.update({ where: { id }, data, include: withRefs });
  }

  async delete(id: string, db: Prisma.TransactionClient = this.prisma): Promise<void> {
    await db.classroom.deleteMany({ where: { id } });
  }

  async lock(id: string, db: Prisma.TransactionClient): Promise<void> {
    await db.$queryRaw`SELECT id FROM lop_hoc WHERE id = ${id} FOR UPDATE`;
  }

  async reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void> {
    await db.classroom.updateMany({ where: { teacherId: fromId }, data: { teacherId: toId } });
  }

  async memberName(classroomId: string, learnerId: string): Promise<string | null> {
    const row = await this.prisma.classroomMember.findUnique({
      where: { classroomId_learnerId: { classroomId, learnerId } },
      select: { learner: { select: { name: true } } },
    });
    return row?.learner.name ?? null;
  }

  async isMember(classroomId: string, learnerId: string): Promise<boolean> {
    const row = await this.prisma.classroomMember.findUnique({
      where: { classroomId_learnerId: { classroomId, learnerId } },
      select: { learnerId: true },
    });
    return row !== null;
  }

  async addMember(classroomId: string, learnerId: string, addedAt: Date): Promise<boolean> {
    try {
      await this.prisma.classroomMember.create({ data: { classroomId, learnerId, addedAt } });
      return true;
    } catch (error) {
      // Already a member, possibly added a moment ago by a request running at the same time.
      if (prismaErrorCode(error) !== 'P2002') throw error;
      return false;
    }
  }

  async removeMember(classroomId: string, learnerId: string): Promise<boolean> {
    const { count } = await this.prisma.classroomMember.deleteMany({
      where: { classroomId, learnerId },
    });
    return count > 0;
  }

  listForLearner(learnerId: string): Promise<ClassWithTerm[]> {
    return this.prisma.classroom.findMany({
      where: { members: { some: { learnerId } } },
      include: withTerm,
      orderBy: [{ term: { startDate: 'desc' } }, { name: 'asc' }],
    });
  }
}
