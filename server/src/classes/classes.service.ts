import {
  type ClassDetail,
  type ClassSummary,
  type CreateClassInput,
  type HomeClassResult,
  type RosterImportResult,
  type RosterRowError,
  type LearnerClass,
  type UpdateClassInput,
} from '@app/shared';
import type { AcademicService } from '../academic/academic.service';
import type { AttemptLimiter } from '../auth/attempt-limiter';
import type { AuthService } from '../auth/auth.service';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import { prismaErrorCode } from '../common/prisma';
import type { Prisma } from '../generated/prisma/client';
import type { ClassesRepository, ClassWithRefs, ClassWithTerm } from './classes.repository';
import type { JoinCodeGenerator } from './join-code';
import { RosterReader } from './roster-reader';
import type { SheetReader } from '../common/workbook';

type Actor = Pick<SessionUser, 'id' | 'role'>;

/** The accounts side of class lists; implemented by the auth module, owner of NGUOI_DUNG. */
export type RosterAccounts = Pick<
  AuthService,
  | 'findRosterAccounts'
  | 'createPendingLearner'
  | 'adoptUnverifiedAccount'
  | 'completeRosterProfile'
  | 'learnerIdsInHomeClass'
  | 'listHomeClasses'
>;

/** Draws per class before giving up; with 10^12 codes even two draws almost never collide. */
const MAX_CODE_DRAWS = 5;

const toSummary = (row: ClassWithRefs): ClassSummary => ({
  used: row._count.examSessions > 0,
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

/** Classes and their members (G2, H2; section 8.2). */
export class ClassesService {
  /**
   * @param limiter counts wrong join codes per learner.
   * @param accounts the account side of class lists (the auth module).
   */
  constructor(
    private readonly repository: ClassesRepository,
    private readonly academic: AcademicService,
    private readonly accounts: RosterAccounts,
    private readonly limiter: AttemptLimiter,
    private readonly clock: Clock,
    private readonly sheets: SheetReader,
    private readonly joinCodes: JoinCodeGenerator,
  ) {}

  teachers() {
    return this.repository.teachers();
  }
  async listClasses(actor: Actor, termId: string): Promise<ClassSummary[]> {
    const rows = await this.repository.listInTerm(
      termId,
      actor.role === 'quan_tri' ? null : actor.id,
    );
    return rows.map(toSummary);
  }

  /**
   * For exam sessions (US-22): the classes, each checked like any change of a class — 404 when
   * it does not exist, 403 when the actor does not teach it.
   */
  async classesForSessions(
    actor: Actor,
    ids: string[],
  ): Promise<{ id: string; name: string; termId: string; subjectId: string }[]> {
    const rows = [];
    for (const id of ids) rows.push(await this.ownedClass(actor, id));
    return rows.map(({ id, name, termId, subjectId }) => ({ id, name, termId, subjectId }));
  }

  /** For notifications (US-23): who is in a class now, with an address when they have one. */
  async recipientsOf(classroomId: string): Promise<{ id: string; email: string | null }[]> {
    return (await this.repository.listMembers(classroomId)).map(({ learner }) => ({
      id: learner.id,
      email: learner.email,
    }));
  }

  /** For red alerts (US-37): the class's teacher, and the learner's name while a member. */
  async alertTargets(
    classroomId: string,
    learnerId: string,
  ): Promise<{ teacherId: string; learnerName: string | null }> {
    const row = await this.repository.findById(classroomId);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp này.');
    return {
      teacherId: row.teacherId,
      learnerName: await this.repository.memberName(classroomId, learnerId),
    };
  }

  async getClass(actor: Actor, id: string): Promise<ClassDetail> {
    const row = await this.ownedClass(actor, id);
    const members = await this.repository.listMembers(id);
    return {
      ...toSummary(row),
      members: members.map(({ learner: { _count, ...learner }, addedAt }) => ({
        ...learner,
        addedAt: addedAt.toISOString(),
        pending: _count.accounts === 0,
      })),
    };
  }

  async createClass(actor: Actor, input: CreateClassInput): Promise<ClassSummary> {
    await this.academic.assertTermOpen(input.termId);
    if (actor.role !== 'quan_tri' && input.teacherId)
      throw new AppError(403, 'FORBIDDEN', 'Bạn không thể tạo lớp thay người dạy khác.');
    if (actor.role === 'quan_tri' && !(await this.teachers()).some((t) => t.id === input.teacherId))
      throw new AppError(400, 'VALIDATION_ERROR', 'Hãy chọn người dạy hợp lệ.');
    for (let draw = 1; ; draw++) {
      try {
        const row = await this.repository.create({
          termId: input.termId,
          subjectId: input.subjectId,
          teacherId: input.teacherId ?? actor.id,
          name: input.name,
          joinCode: this.joinCodes.next(),
          createdAt: this.clock.now(),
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
  }

  async updateClass(actor: Actor, id: string, input: UpdateClassInput): Promise<ClassSummary> {
    const row = await this.ownedClass(actor, id);
    await this.academic.assertTermOpen(row.termId);
    try {
      return toSummary(await this.repository.update(id, input));
    } catch (error) {
      if (prismaErrorCode(error) === 'P2003') throw missingSubject();
      throw error;
    }
  }

  async deleteClass(actor: Actor, id: string): Promise<void> {
    const row = await this.ownedClass(actor, id);
    await this.academic.assertTermOpen(row.termId);
    try {
      await this.repository.delete(id);
    } catch (error) {
      if (prismaErrorCode(error) === 'P2003') {
        throw new AppError(409, 'CONFLICT', 'Lớp này đã có ca thi, chỉ quản trị viên xóa được.');
      }
      throw error;
    }
  }

  // For `DeletionService`, inside its transaction and after its own checks.

  lockForDeletion(id: string, db: Prisma.TransactionClient): Promise<void> {
    return this.repository.lock(id, db);
  }

  /** The class and its member list; its sessions must be gone already. */
  deleteRow(id: string, db: Prisma.TransactionClient): Promise<void> {
    return this.repository.delete(id, db);
  }

  reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void> {
    return this.repository.reassign(fromId, toId, db);
  }

  async removeMember(actor: Actor, id: string, learnerId: string): Promise<void> {
    const row = await this.ownedClass(actor, id);
    await this.academic.assertTermOpen(row.termId);
    if (!(await this.repository.removeMember(id, learnerId))) {
      throw new AppError(404, 'NOT_FOUND', 'Người này không có trong lớp.');
    }
  }

  /** A learner joins with the class's code; joining twice changes nothing. */
  async join(actor: Actor, code: string): Promise<LearnerClass> {
    const { repository, limiter } = this;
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
        await this.academic.assertTermOpen(row.termId);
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
      await repository.addMember(row.id, actor.id, this.clock.now());
      return toLearnerClass(row);
    } finally {
      release();
    }
  }

  async listMyClasses(actor: Actor): Promise<LearnerClass[]> {
    return (await this.repository.listForLearner(actor.id)).map(toLearnerClass);
  }

  /** Adds the people of an `.xlsx` class list; rows with mistakes are reported, not imported. */
  async importMembers(actor: Actor, id: string, file: Buffer): Promise<RosterImportResult> {
    const { repository, accounts, clock } = this;
    const row = await this.ownedClass(actor, id);
    await this.academic.assertTermOpen(row.termId);
    const reader = new RosterReader(await this.today());
    const roster = reader.read(await this.sheets.readFirstSheet(file));
    if (!roster.ok) throw new AppError(400, 'VALIDATION_ERROR', roster.message);

    const result = { added: 0, created: 0, alreadyMembers: 0 };
    const errors: RosterRowError[] = [...roster.errors];
    for (const person of roster.rows) {
      try {
        const { byEmail, byCode } = await accounts.findRosterAccounts(person);
        if (byEmail && byCode && byEmail.id !== byCode.id) {
          errors.push({ row: person.row, message: 'Email và mã thuộc hai tài khoản khác nhau.' });
          continue;
        }
        const account = byEmail ?? byCode;
        if (!account) {
          const learnerId = await accounts.createPendingLearner(person);
          await repository.addMember(id, learnerId, clock.now());
          result.created++;
          continue;
        }
        if (account.role !== 'nguoi_hoc') {
          errors.push({
            row: person.row,
            message: 'Email hoặc mã này không phải của tài khoản người học.',
          });
          continue;
        }
        // Found by code only, but the file names another address: probably the wrong person.
        if (!byEmail && person.email && account.email && account.email !== person.email) {
          errors.push({
            row: person.row,
            message: 'Mã này thuộc một tài khoản có email khác với email trong file.',
          });
          continue;
        }
        // Only an address the school itself lists may become a verified one (ADR 0008).
        const adopted = byEmail !== null && !byEmail.emailVerified;
        if (adopted) await accounts.adoptUnverifiedAccount(account, person);
        await accounts.completeRosterProfile(account, person);
        const isNew = await repository.addMember(id, account.id, clock.now());
        if (!isNew) result.alreadyMembers++;
        else if (adopted) result.created++;
        else result.added++;
      } catch (error) {
        // Another request took the address or the code between our lookup and our write.
        if (prismaErrorCode(error) !== 'P2002') throw error;
        errors.push({ row: person.row, message: 'Email hoặc mã vừa được tài khoản khác dùng.' });
      }
    }
    return { ...result, errors: errors.sort((a, b) => a.row - b.row) };
  }

  /** Adds every learner of a home class such as 10A1. */
  async addHomeClass(actor: Actor, id: string, homeClass: string): Promise<HomeClassResult> {
    const row = await this.ownedClass(actor, id);
    await this.academic.assertTermOpen(row.termId);
    const learnerIds = await this.accounts.learnerIdsInHomeClass(homeClass);
    if (learnerIds.length === 0) {
      throw new AppError(404, 'NOT_FOUND', `Không có người học nào thuộc lớp gốc "${homeClass}".`);
    }
    const result = { added: 0, alreadyMembers: 0 };
    for (const learnerId of learnerIds) {
      if (await this.repository.addMember(id, learnerId, this.clock.now())) result.added++;
      else result.alreadyMembers++;
    }
    return result;
  }

  listHomeClasses(): Promise<string[]> {
    return this.accounts.listHomeClasses();
  }

  /** Today at the school, `YYYY-MM-DD`: no one on a class list is born after it. */
  private async today(): Promise<string> {
    const { timezone } = await this.academic.getSchoolSettings();
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(this.clock.now());
  }

  /** The class, if the actor teaches it (administrators may open every class). */
  private async ownedClass(actor: Actor, id: string): Promise<ClassWithRefs> {
    const row = await this.repository.findById(id);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp này.');
    if (row.teacherId !== actor.id && actor.role !== 'quan_tri') {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền với lớp này.');
    }
    return row;
  }
}
