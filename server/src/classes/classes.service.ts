import {
  JOIN_CODE_ALPHABET,
  JOIN_CODE_LENGTH,
  type ClassDetail,
  type ClassSummary,
  type CreateClassInput,
  type LearnerClass,
  type UpdateClassInput,
} from '@app/shared';
import { randomInt } from 'node:crypto';
import type { AcademicService } from '../academic/academic.service';
import type { AttemptLimiter } from '../auth/attempt-limiter';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import { prismaErrorCode } from '../common/prisma';
import type { ClassesRepository, ClassWithRefs, ClassWithTerm } from './classes.repository';

type Actor = Pick<SessionUser, 'id' | 'role'>;

/** Classes and their members (G2, H2; section 8.2). */
export interface ClassesService {
  listClasses(actor: Actor, termId: string): Promise<ClassSummary[]>;
  getClass(actor: Actor, id: string): Promise<ClassDetail>;
  createClass(actor: Actor, input: CreateClassInput): Promise<ClassSummary>;
  updateClass(actor: Actor, id: string, input: UpdateClassInput): Promise<ClassSummary>;
  deleteClass(actor: Actor, id: string): Promise<void>;
  removeMember(actor: Actor, id: string, learnerId: string): Promise<void>;
  /** A learner joins with the class's code; joining twice changes nothing. */
  join(actor: Actor, code: string): Promise<LearnerClass>;
  listMyClasses(actor: Actor): Promise<LearnerClass[]>;
}

/** Eight characters from 32: about 10^12 codes, so guessing one is hopeless. */
export function randomJoinCode(): string {
  let code = '';
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) {
    code += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
  }
  return code;
}

/** Draws per class before giving up; with 10^12 codes even two draws almost never collide. */
const MAX_CODE_DRAWS = 5;

const toSummary = (row: ClassWithRefs): ClassSummary => ({
  id: row.id,
  termId: row.termId,
  name: row.name,
  subject: { id: row.subject.id, code: row.subject.code, name: row.subject.name },
  teacher: row.teacher,
  joinCode: row.joinCode,
  memberCount: row._count.members,
  createdAt: row.createdAt.toISOString(),
});

const toLearnerClass = (row: ClassWithTerm): LearnerClass => ({
  id: row.id,
  termId: row.termId,
  termName: `${row.term.name} · ${row.term.academicYear.name}`,
  name: row.name,
  subject: { id: row.subject.id, code: row.subject.code, name: row.subject.name },
  teacherName: row.teacher.name,
});

const missingSubject = () =>
  new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [
    { path: 'subjectId', message: 'Môn học không tồn tại.' },
  ]);

const joinKey = (userId: string) => `join:${userId}`;

export function createClassesService(deps: {
  repository: ClassesRepository;
  academic: AcademicService;
  clock: Clock;
  /** Counts wrong join codes per learner. */
  limiter: AttemptLimiter;
  newJoinCode?: () => string;
}): ClassesService {
  const { repository, academic, clock, limiter, newJoinCode = randomJoinCode } = deps;

  /** The class, if the actor teaches it (administrators may open every class). */
  async function ownedClass(actor: Actor, id: string): Promise<ClassWithRefs> {
    const row = await repository.findById(id);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp này.');
    if (row.teacherId !== actor.id && actor.role !== 'quan_tri') {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền với lớp này.');
    }
    return row;
  }

  return {
    async listClasses(actor, termId) {
      const rows = await repository.listInTerm(termId, actor.role === 'quan_tri' ? null : actor.id);
      return rows.map(toSummary);
    },

    async getClass(actor, id) {
      const row = await ownedClass(actor, id);
      const members = await repository.listMembers(id);
      return {
        ...toSummary(row),
        members: members.map(({ learner, addedAt }) => ({
          ...learner,
          addedAt: addedAt.toISOString(),
        })),
      };
    },

    async createClass(actor, input) {
      await academic.assertTermOpen(input.termId);
      for (let draw = 1; ; draw++) {
        try {
          const row = await repository.create({
            termId: input.termId,
            subjectId: input.subjectId,
            teacherId: actor.id,
            name: input.name,
            joinCode: newJoinCode(),
            createdAt: clock.now(),
          });
          return toSummary(row);
        } catch (error) {
          const code = prismaErrorCode(error);
          // The join code is the only unique column a new class can collide on.
          if (code === 'P2002' && draw < MAX_CODE_DRAWS) continue;
          if (code === 'P2003') throw missingSubject();
          throw error;
        }
      }
    },

    async updateClass(actor, id, input) {
      const row = await ownedClass(actor, id);
      await academic.assertTermOpen(row.termId);
      try {
        return toSummary(await repository.update(id, input));
      } catch (error) {
        if (prismaErrorCode(error) === 'P2003') throw missingSubject();
        throw error;
      }
    },

    async deleteClass(actor, id) {
      const row = await ownedClass(actor, id);
      await academic.assertTermOpen(row.termId);
      try {
        await repository.delete(id);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2003') {
          throw new AppError(409, 'CONFLICT', 'Lớp này đã có ca thi, không xóa được.');
        }
        throw error;
      }
    },

    async removeMember(actor, id, learnerId) {
      const row = await ownedClass(actor, id);
      await academic.assertTermOpen(row.termId);
      if (!(await repository.removeMember(id, learnerId))) {
        throw new AppError(404, 'NOT_FOUND', 'Người này không có trong lớp.');
      }
    },

    async join(actor, code) {
      const key = joinKey(actor.id);
      const check = limiter.check(key);
      if (check.blocked) {
        const minutes = Math.ceil(check.retryAfterMs / 60_000);
        throw new AppError(
          429,
          'RATE_LIMITED',
          `Bạn đã nhập sai mã quá nhiều lần. Vui lòng thử lại sau ${minutes} phút.`,
          { retryAfterSeconds: Math.ceil(check.retryAfterMs / 1000) },
        );
      }
      const release = limiter.hold(key);
      try {
        const row = await repository.findByJoinCode(code);
        if (!row) {
          limiter.recordFailure(key);
          throw new AppError(
            404,
            'NOT_FOUND',
            'Mã tham gia không đúng. Hãy kiểm tra lại với người dạy.',
          );
        }
        limiter.reset(key);
        // Already in: nothing to add, also after the term has ended.
        if (await repository.isMember(row.id, actor.id)) return toLearnerClass(row);
        try {
          await academic.assertTermOpen(row.termId);
        } catch (error) {
          if (error instanceof AppError && error.code === 'TERM_CLOSED') {
            throw new AppError(
              409,
              'TERM_CLOSED',
              'Lớp này thuộc kì học đã kết thúc, không vào được nữa.',
            );
          }
          throw error;
        }
        await repository.addMember(row.id, actor.id, clock.now());
        return toLearnerClass(row);
      } finally {
        release();
      }
    },

    async listMyClasses(actor) {
      return (await repository.listForLearner(actor.id)).map(toLearnerClass);
    },
  };
}
