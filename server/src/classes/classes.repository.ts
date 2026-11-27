import { prismaErrorCode, type PrismaClient } from '../common/prisma';
import type { Classroom, Subject } from '../generated/prisma/client';

const withRefs = {
  subject: true,
  teacher: { select: { id: true, name: true } },
  _count: { select: { members: true } },
} as const;

export type ClassWithRefs = Classroom & {
  subject: Subject;
  teacher: { id: string; name: string };
  _count: { members: number };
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
  /** Classes of a term, of one teacher or (teacherId null) of everyone. */
  listInTerm(termId: string, teacherId: string | null): Promise<ClassWithRefs[]>;
  findById(id: string): Promise<ClassWithRefs | null>;
  findByJoinCode(joinCode: string): Promise<ClassWithTerm | null>;
  listMembers(classroomId: string): Promise<MemberRow[]>;
  create(data: {
    termId: string;
    subjectId: string;
    teacherId: string;
    name: string;
    joinCode: string;
    createdAt: Date;
  }): Promise<ClassWithRefs>;
  update(id: string, data: { name?: string; subjectId?: string }): Promise<ClassWithRefs>;
  delete(id: string): Promise<void>;
  isMember(classroomId: string, learnerId: string): Promise<boolean>;
  /** Adds the learner unless already a member. @returns true when the learner was added. */
  addMember(classroomId: string, learnerId: string, addedAt: Date): Promise<boolean>;
  /** @returns false when the learner was not a member. */
  removeMember(classroomId: string, learnerId: string): Promise<boolean>;
  /** Classes a learner belongs to, newest term first. */
  listForLearner(learnerId: string): Promise<ClassWithTerm[]>;
}

export function createClassesRepository(prisma: PrismaClient): ClassesRepository {
  return {
    listInTerm: (termId, teacherId) =>
      prisma.classroom.findMany({
        where: { termId, ...(teacherId && { teacherId }) },
        include: withRefs,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    findById: (id) => prisma.classroom.findUnique({ where: { id }, include: withRefs }),
    findByJoinCode: (joinCode) =>
      prisma.classroom.findUnique({ where: { joinCode }, include: withTerm }),
    listMembers: (classroomId) =>
      prisma.classroomMember.findMany({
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
      }),
    create: (data) => prisma.classroom.create({ data, include: withRefs }),
    update: (id, data) => prisma.classroom.update({ where: { id }, data, include: withRefs }),
    async delete(id) {
      await prisma.classroom.delete({ where: { id } });
    },
    async isMember(classroomId, learnerId) {
      const row = await prisma.classroomMember.findUnique({
        where: { classroomId_learnerId: { classroomId, learnerId } },
        select: { learnerId: true },
      });
      return row !== null;
    },
    async addMember(classroomId, learnerId, addedAt) {
      try {
        await prisma.classroomMember.create({ data: { classroomId, learnerId, addedAt } });
        return true;
      } catch (error) {
        // Already a member, possibly added a moment ago by a request running at the same time.
        if (prismaErrorCode(error) !== 'P2002') throw error;
        return false;
      }
    },
    async removeMember(classroomId, learnerId) {
      const { count } = await prisma.classroomMember.deleteMany({
        where: { classroomId, learnerId },
      });
      return count > 0;
    },
    listForLearner: (learnerId) =>
      prisma.classroom.findMany({
        where: { members: { some: { learnerId } } },
        include: withTerm,
        orderBy: [{ term: { startDate: 'desc' } }, { name: 'asc' }],
      }),
  };
}
