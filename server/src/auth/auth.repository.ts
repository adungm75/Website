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
  deleteUser(userId: string, db?: Prisma.TransactionClient): Promise<void>;
  /** Holds an exclusive lock on the user until the transaction ends. */
  lockUser(userId: string, db: Prisma.TransactionClient): Promise<void>;
  /** Runs `work` in one database transaction; everything it writes is kept or dropped together. */
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
  /** Makes the verified owner of `adminEmail` an administrator; a no-op for anyone else. */
  promoteAdministrator(userId: string, adminEmail: string): Promise<void>;
  listUsers(filter: UserFilter): Promise<{ items: User[]; total: number }>;
}

type PendingLearnerData = Parameters<AuthRepository['createPendingLearner']>[0];
type ProfileData = Parameters<AuthRepository['updateProfile']>[1];

export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findUserById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  findUserByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findUserByPhone(phoneNumber: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { phoneNumber } });
  }

  findUserByCode(code: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { code } });
  }

  async listAccounts(userId: string): Promise<LinkedAccount[]> {
    const accounts = await this.prisma.account.findMany({
      where: { userId },
      select: { providerId: true, password: true },
    });
    return accounts.map((account) => ({
      providerId: account.providerId,
      hasPassword: Boolean(account.password),
    }));
  }

  async setCredentialPassword(userId: string, passwordHash: string): Promise<void> {
    // Better Auth identifies the password sign-in of a user by the user's own id.
    await this.prisma.account.upsert({
      where: { providerId_accountId: { providerId: 'credential', accountId: userId } },
      create: { userId, providerId: 'credential', accountId: userId, password: passwordHash },
      update: { password: passwordHash },
    });
  }

  updateProfile(userId: string, data: ProfileData): Promise<User> {
    return this.prisma.user.update({ where: { id: userId }, data });
  }

  createPendingLearner(data: PendingLearnerData): Promise<User> {
    return this.prisma.user.create({ data: { ...data, role: 'nguoi_hoc' } });
  }

  async deleteCredential(userId: string): Promise<void> {
    await this.prisma.account.deleteMany({ where: { userId, providerId: 'credential' } });
  }

  async resetToPending(userId: string, name: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.account.deleteMany({ where: { userId } }),
      this.prisma.session.deleteMany({ where: { userId } }),
      this.prisma.user.update({ where: { id: userId }, data: { name, emailVerified: true } }),
    ]);
  }

  async learnerIdsInHomeClass(homeClass: string): Promise<string[]> {
    const users = await this.prisma.user.findMany({
      where: { role: 'nguoi_hoc', homeClass },
      select: { id: true },
    });
    return users.map((user) => user.id);
  }

  async listHomeClasses(): Promise<string[]> {
    const rows = await this.prisma.user.findMany({
      where: { role: 'nguoi_hoc', homeClass: { not: null } },
      distinct: ['homeClass'],
      select: { homeClass: true },
      orderBy: { homeClass: 'asc' },
    });
    return rows.map((row) => row.homeClass!);
  }

  setRole(
    userId: string,
    role: Role,
    db: Pick<Prisma.TransactionClient, 'user'> = this.prisma,
  ): Promise<User> {
    return db.user.update({ where: { id: userId }, data: { role } });
  }

  async deleteUser(userId: string, db: Prisma.TransactionClient = this.prisma): Promise<void> {
    await db.user.deleteMany({ where: { id: userId } });
  }

  async lockUser(userId: string, db: Prisma.TransactionClient): Promise<void> {
    await db.$queryRaw`SELECT id FROM nguoi_dung WHERE id = ${userId} FOR UPDATE`;
  }

  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }

  async promoteAdministrator(userId: string, adminEmail: string): Promise<void> {
    await this.prisma.user.updateMany({
      where: { id: userId, email: adminEmail, emailVerified: true, role: { not: 'quan_tri' } },
      data: { role: 'quan_tri' },
    });
  }

  async listUsers({
    q,
    role,
    page,
    pageSize,
  }: UserFilter): Promise<{ items: User[]; total: number }> {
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
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total };
  }
}
