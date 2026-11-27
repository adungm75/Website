import type { Role } from '@app/shared';
import type { PrismaClient } from '../common/prisma';
import type { Prisma, User } from '../generated/prisma/client';

export type { User };

export interface LinkedAccount {
  /** `credential`, `google` or `microsoft`. */
  providerId: string;
  hasPassword: boolean;
}

export interface UserFilter {
  /** Matches name, e-mail, phone number or code. */
  q?: string;
  role?: Role;
  page: number;
  pageSize: number;
}

/**
 * Reads and writes of NGUOI_DUNG and TAI_KHOAN_LIEN_KET that the sign-in library does not
 * cover. Sessions, verification codes and ordinary account rows are written by Better Auth.
 */
export interface AuthRepository {
  findUserById(id: string): Promise<User | null>;
  findUserByEmail(email: string): Promise<User | null>;
  findUserByPhone(phoneNumber: string): Promise<User | null>;
  findUserByCode(code: string): Promise<User | null>;
  listAccounts(userId: string): Promise<LinkedAccount[]>;
  /** Creates the password sign-in of a user or replaces its password hash. */
  setCredentialPassword(userId: string, passwordHash: string): Promise<void>;
  updateProfile(
    userId: string,
    data: { name?: string; birthDate?: Date; code?: string | null; homeClass?: string },
  ): Promise<User>;
  /** A learner row from a class list, with no linked account. */
  createPendingLearner(data: {
    name: string;
    email: string | null;
    emailVerified: boolean;
    code: string | null;
    birthDate: Date | null;
    homeClass: string | null;
    createdAt: Date;
  }): Promise<User>;
  /** Removes the password sign-in of a user, if any. */
  deleteCredential(userId: string): Promise<void>;
  /**
   * Turns an account that was never verified into a row waiting for activation: its unusable
   * password and sessions go, the name and a verified address come from the class list.
   */
  resetToPending(userId: string, name: string): Promise<void>;
  learnerIdsInHomeClass(homeClass: string): Promise<string[]>;
  listHomeClasses(): Promise<string[]>;
  setRole(userId: string, role: Role, db?: Pick<Prisma.TransactionClient, 'user'>): Promise<User>;
  /** Removes a user with its sessions and linked accounts. */
  deleteUser(userId: string): Promise<void>;
  /** Runs `work` in one database transaction; everything it writes is kept or dropped together. */
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
  /** Makes the verified owner of `adminEmail` an administrator; a no-op for anyone else. */
  promoteAdministrator(userId: string, adminEmail: string): Promise<void>;
  listUsers(filter: UserFilter): Promise<{ items: User[]; total: number }>;
}

export function createAuthRepository(prisma: PrismaClient): AuthRepository {
  return {
    findUserById: (id) => prisma.user.findUnique({ where: { id } }),
    findUserByEmail: (email) => prisma.user.findUnique({ where: { email } }),
    findUserByPhone: (phoneNumber) => prisma.user.findUnique({ where: { phoneNumber } }),
    findUserByCode: (code) => prisma.user.findUnique({ where: { code } }),

    async listAccounts(userId) {
      const accounts = await prisma.account.findMany({
        where: { userId },
        select: { providerId: true, password: true },
      });
      return accounts.map((account) => ({
        providerId: account.providerId,
        hasPassword: Boolean(account.password),
      }));
    },

    async setCredentialPassword(userId, passwordHash) {
      // Better Auth identifies the password sign-in of a user by the user's own id.
      await prisma.account.upsert({
        where: { providerId_accountId: { providerId: 'credential', accountId: userId } },
        create: { userId, providerId: 'credential', accountId: userId, password: passwordHash },
        update: { password: passwordHash },
      });
    },

    updateProfile: (userId, data) => prisma.user.update({ where: { id: userId }, data }),

    createPendingLearner: (data) => prisma.user.create({ data: { ...data, role: 'nguoi_hoc' } }),

    async deleteCredential(userId) {
      await prisma.account.deleteMany({ where: { userId, providerId: 'credential' } });
    },

    async resetToPending(userId, name) {
      await prisma.$transaction([
        prisma.account.deleteMany({ where: { userId } }),
        prisma.session.deleteMany({ where: { userId } }),
        prisma.user.update({ where: { id: userId }, data: { name, emailVerified: true } }),
      ]);
    },

    async learnerIdsInHomeClass(homeClass) {
      const users = await prisma.user.findMany({
        where: { role: 'nguoi_hoc', homeClass },
        select: { id: true },
      });
      return users.map((user) => user.id);
    },

    async listHomeClasses() {
      const rows = await prisma.user.findMany({
        where: { role: 'nguoi_hoc', homeClass: { not: null } },
        distinct: ['homeClass'],
        select: { homeClass: true },
        orderBy: { homeClass: 'asc' },
      });
      return rows.map((row) => row.homeClass!);
    },

    setRole: (userId, role, db = prisma) =>
      db.user.update({ where: { id: userId }, data: { role } }),

    async deleteUser(userId) {
      await prisma.user.delete({ where: { id: userId } });
    },

    transaction: (work) => prisma.$transaction(work),

    async promoteAdministrator(userId, adminEmail) {
      await prisma.user.updateMany({
        where: { id: userId, email: adminEmail, emailVerified: true, role: { not: 'quan_tri' } },
        data: { role: 'quan_tri' },
      });
    },

    async listUsers({ q, role, page, pageSize }) {
      const where: Prisma.UserWhereInput = {
        ...(role && { role }),
        ...(q && {
          OR: [
            { name: { contains: q } },
            { email: { contains: q } },
            { phoneNumber: { contains: q } },
            { code: { contains: q } },
          ],
        }),
      };
      const [items, total] = await prisma.$transaction([
        prisma.user.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.user.count({ where }),
      ]);
      return { items, total };
    },
  };
}
