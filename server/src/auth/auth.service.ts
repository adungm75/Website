import type {
  AdminUser,
  AdminUserList,
  adminUserQuerySchema,
  ChangeRoleInput,
  Me,
  phoneSignUpSchema,
  PublicConfig,
  Role,
  SignInMethod,
  updateProfileSchema,
} from '@app/shared';
import type { z } from 'zod';
import type { AcademicService } from '../academic/academic.service';
import type { AuditLog } from '../common/audit';
import type { Authenticate, SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import type { Env } from '../common/env';
import { AppError } from '../common/errors';
import type { Prisma } from '../generated/prisma/client';
import { attemptKey, lockedError, type AttemptLimiter } from './attempt-limiter';
import { isWrongCode, translateAuthError } from './auth-errors';
import type { AuthRepository, User } from './auth.repository';
import type { Auth } from './better-auth';

type UpdateProfile = z.output<typeof updateProfileSchema>;
type PhoneSignUp = z.output<typeof phoneSignUpSchema>;
type UserQuery = z.output<typeof adminUserQuerySchema>;

/** What a class list needs to know about an existing account. */
export interface RosterAccount {
  id: string;
  role: Role;
  email: string | null;
  emailVerified: boolean;
  code: string | null;
  birthDate: Date | null;
  homeClass: string | null;
}

/** One person of a class list; `birthDate` is `YYYY-MM-DD`. */
export interface RosterPerson {
  name: string;
  email: string | null;
  code: string | null;
  birthDate: string | null;
  homeClass: string | null;
}

const toRosterAccount = (user: User): RosterAccount => ({
  id: user.id,
  role: user.role,
  email: user.email,
  emailVerified: user.emailVerified,
  code: user.code,
  birthDate: user.birthDate,
  homeClass: user.homeClass,
});

/** A calendar day is stored as UTC midnight and travels as `YYYY-MM-DD`. */
const toIsoDay = (date: Date) => date.toISOString().slice(0, 10);
const fromIsoDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

function toAdminUser(user: User): AdminUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phoneNumber: user.phoneNumber,
    role: user.role,
    code: user.code,
    homeClass: user.homeClass,
    createdAt: user.createdAt.toISOString(),
  };
}

function toSessionUser(user: User): SessionUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    phoneNumber: user.phoneNumber,
    role: user.role,
    code: user.code,
    homeClass: user.homeClass,
    birthDate: user.birthDate,
  };
}

/** Errors thrown by `auth.api.*` calls carry the HTTP status and the library's error body. */
function toAppError(error: unknown): unknown {
  const { statusCode, body } = error as { statusCode?: unknown; body?: unknown };
  return typeof statusCode === 'number' ? translateAuthError(statusCode, body) : error;
}

/** Accounts, profiles and roles (US-05 to US-11), and the account side of class lists. */
export class AuthService {
  constructor(
    private readonly auth: Auth,
    private readonly env: Env,
    private readonly clock: Clock,
    private readonly repository: AuthRepository,
    private readonly academic: AcademicService,
    private readonly audit: AuditLog,
    private readonly limiter: AttemptLimiter,
  ) {}

  /** The user behind the session cookie of a request, or null. An arrow, so it can be passed on. */
  readonly authenticate: Authenticate = async (headers) => {
    const session = await this.auth.api.getSession({ headers });
    if (!session) return null;
    const { user } = session;
    return {
      id: user.id,
      name: user.name,
      email: user.email ?? null,
      emailVerified: user.emailVerified,
      phoneNumber: user.phoneNumber ?? null,
      role: user.role as Role,
      code: user.code ?? null,
      homeClass: user.homeClass ?? null,
      birthDate: user.birthDate ?? null,
      sessionId: session.session.id,
    };
  };

  async getMe(user: SessionUser): Promise<Me> {
    const [accounts, school] = await Promise.all([
      this.repository.listAccounts(user.id),
      this.academic.getSchoolSettings(),
    ]);
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      phoneNumber: user.phoneNumber,
      role: user.role,
      code: user.code,
      homeClass: user.homeClass,
      birthDate: user.birthDate ? toIsoDay(user.birthDate) : null,
      hasPassword: accounts.some((account) => account.hasPassword),
      linkedProviders: (['google', 'microsoft'] as const).filter((provider) =>
        accounts.some((account) => account.providerId === provider),
      ),
      // Students under 16 need a parent's consent before the camera may run (decision 11),
      // so a high school has to know every learner's age.
      needsBirthDate:
        school.schoolType === 'pho_thong' && user.role === 'nguoi_hoc' && !user.birthDate,
    };
  }

  async updateProfile(user: SessionUser, changes: UpdateProfile): Promise<Me> {
    if (changes.birthDate !== undefined && changes.birthDate > toIsoDay(this.clock.now())) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [
        { path: 'birthDate', message: 'Ngày sinh không thể ở tương lai.' },
      ]);
    }
    if (changes.code) {
      const owner = await this.repository.findUserByCode(changes.code);
      if (owner && owner.id !== user.id) {
        throw new AppError(409, 'CONFLICT', 'Mã số này đã được dùng cho một tài khoản khác.');
      }
    }
    const updated = await this.repository.updateProfile(user.id, {
      name: changes.name,
      code: changes.code,
      birthDate: changes.birthDate === undefined ? undefined : fromIsoDay(changes.birthDate),
    });
    return this.getMe(toSessionUser(updated));
  }

  async getPublicConfig(): Promise<PublicConfig> {
    const { env } = this;
    const school = await this.academic.getSchoolSettings();
    const google = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
    const microsoft = Boolean(
      env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET && env.MICROSOFT_TENANT_ID,
    );
    // High school: students sign in with Google, so it leads and the Microsoft button stays
    // hidden (decision 12). University: the school's own Microsoft account leads.
    const external: SignInMethod[] =
      school.schoolType === 'pho_thong'
        ? [...(google ? (['google'] as const) : [])]
        : [
            ...(microsoft ? (['microsoft'] as const) : []),
            ...(google ? (['google'] as const) : []),
          ];
    return {
      schoolType: school.schoolType,
      schoolName: school.schoolName,
      systemName: school.systemName,
      signInMethods: [...external, 'email', 'phone'],
      devLogin: env.NODE_ENV === 'development',
    };
  }

  /**
   * Opens an account for a phone number that just proved itself with an OTP.
   * @returns the `Set-Cookie` lines of the new session.
   */
  async signUpWithPhone({ phoneNumber, code, name, password }: PhoneSignUp): Promise<string[]> {
    const { auth, repository, limiter } = this;
    const key = attemptKey('code', phoneNumber);
    const state = limiter.check(key);
    if (state.blocked) throw lockedError(state.retryAfterMs);
    const release = limiter.hold(key);

    const existing = await repository.findUserByPhone(phoneNumber);
    const registered =
      existing !== null &&
      (await repository.listAccounts(existing.id)).some((account) => account.hasPassword);

    const body = { phoneNumber, code };
    let verified;
    try {
      // A registered number only has its code checked: no session for someone who merely
      // holds the phone but did not give the password.
      verified = registered
        ? (await auth.api.consumePhoneNumberOTP({ body }), null)
        : await auth.api.verifyPhoneNumber({ body, returnHeaders: true });
    } catch (error) {
      if (isWrongCode((error as { body?: unknown }).body)) limiter.recordFailure(key);
      throw toAppError(error);
    } finally {
      release();
    }
    limiter.reset(key);

    const userId = verified?.response.user?.id;
    if (!verified || !userId) {
      throw new AppError(
        409,
        'CONFLICT',
        'Số điện thoại này đã có tài khoản. Hãy đăng nhập, hoặc dùng "Quên mật khẩu".',
      );
    }
    try {
      const context = await auth.$context;
      await repository.setCredentialPassword(userId, await context.password.hash(password));
      await repository.updateProfile(userId, { name });
    } catch (error) {
      // The number was verified, which created the user and a session; without a password
      // they are an account nobody can sign in to. Drop what this request made.
      if (!existing) await repository.deleteUser(userId).catch(() => undefined);
      throw error;
    }
    return verified.headers.getSetCookie();
  }

  async listUsers(query: UserQuery): Promise<AdminUserList> {
    const { items, total } = await this.repository.listUsers(query);
    return {
      items: items.map(toAdminUser),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** Grants or withdraws the teacher role and records it in the audit log. */
  async changeRole(
    actor: SessionUser,
    userId: string,
    role: ChangeRoleInput['role'],
  ): Promise<AdminUser> {
    const { repository, audit } = this;
    const target = await repository.findUserById(userId);
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tài khoản này.');
    if (target.role === 'quan_tri') {
      throw new AppError(403, 'FORBIDDEN', 'Không đổi được vai trò của quản trị viên.');
    }
    if (target.role === role) return toAdminUser(target);

    // The role and its audit entry stand or fall together.
    const updated = await repository.transaction(async (db) => {
      const user = await repository.setRole(userId, role, db);
      await audit.record(
        {
          actorId: actor.id,
          action: 'user.role.change',
          entity: 'user',
          entityId: userId,
          details: { from: target.role, to: role },
        },
        db,
      );
      return user;
    });
    return toAdminUser(updated);
  }

  // For `DeletionService`.

  /** The account to delete; administrators are refused, the one asking included. */
  async deletableUser(userId: string): Promise<{ id: string; name: string; role: Role }> {
    const target = await this.repository.findUserById(userId);
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tài khoản này.');
    if (target.role === 'quan_tri') {
      throw new AppError(403, 'FORBIDDEN', 'Không xóa được tài khoản quản trị viên.');
    }
    return { id: target.id, name: target.name, role: target.role };
  }

  lockForDeletion(userId: string, db: Prisma.TransactionClient): Promise<void> {
    return this.repository.lockUser(userId, db);
  }

  /** The account with its sign-ins, consents, memberships and notifications. */
  deleteRow(userId: string, db: Prisma.TransactionClient): Promise<void> {
    return this.repository.deleteUser(userId, db);
  }

  // Class lists (US-15). The classes module reaches NGUOI_DUNG only through these.

  /** The accounts an e-mail address and a code belong to, if any. */
  async findRosterAccounts({
    email,
    code,
  }: {
    email: string | null;
    code: string | null;
  }): Promise<{ byEmail: RosterAccount | null; byCode: RosterAccount | null }> {
    const [byEmail, byCode] = await Promise.all([
      email ? this.repository.findUserByEmail(email) : null,
      code ? this.repository.findUserByCode(code) : null,
    ]);
    return {
      byEmail: byEmail && toRosterAccount(byEmail),
      byCode: byCode && toRosterAccount(byCode),
    };
  }

  /**
   * Opens an account waiting for activation: no way to sign in yet. Its address counts as
   * verified because the school provided it, so the first Google or Microsoft sign-in with that
   * address takes it over; an e-mail sign-up still has to confirm the mailed code (ADR 0008).
   * @returns the id of the new account.
   */
  async createPendingLearner(person: RosterPerson): Promise<string> {
    const user = await this.repository.createPendingLearner({
      name: person.name,
      email: person.email,
      emailVerified: person.email !== null,
      code: person.code,
      birthDate: person.birthDate ? fromIsoDay(person.birthDate) : null,
      homeClass: person.homeClass,
      createdAt: this.clock.now(),
    });
    return user.id;
  }

  /**
   * An account whose address was never verified belongs to nobody yet: it becomes a row waiting
   * for activation with the name from the class list, and its unusable password goes.
   */
  async adoptUnverifiedAccount(account: RosterAccount, person: RosterPerson): Promise<void> {
    await this.repository.resetToPending(account.id, person.name);
  }

  /** Fills code, birth date and home class where the account has none; never overwrites. */
  async completeRosterProfile(account: RosterAccount, person: RosterPerson): Promise<void> {
    const changes = {
      ...(!account.code && person.code && { code: person.code }),
      ...(!account.birthDate && person.birthDate && { birthDate: fromIsoDay(person.birthDate) }),
      ...(!account.homeClass && person.homeClass && { homeClass: person.homeClass }),
    };
    if (Object.keys(changes).length > 0) await this.repository.updateProfile(account.id, changes);
  }

  /** Learners whose home class is `homeClass`. */
  learnerIdsInHomeClass(homeClass: string): Promise<string[]> {
    return this.repository.learnerIdsInHomeClass(homeClass);
  }

  /** Home classes that learners belong to, sorted. */
  listHomeClasses(): Promise<string[]> {
    return this.repository.listHomeClasses();
  }
}
