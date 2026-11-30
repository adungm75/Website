import type { PrismaClient } from '../common/prisma';
import type { Prisma } from '../generated/prisma/client';

/** One message of PHIEN_AI.tin_nhan. */
export interface StoredMessage {
  role: 'user' | 'assistant';
  content: string;
  /** ISO time; the daily quota counts the user turns of the school's day. */
  at: string;
  /** What the turn asked: a reply, a set of questions, a clean-up of pasted text. */
  kind: 'chat' | 'generate' | 'normalize';
  /** The draft a generation produced. */
  draftId?: string;
}

export interface AiSessionRow {
  id: string;
  teacherId: string;
  title: string;
  messages: StoredMessage[];
  turnCount: number;
  createdAt: Date;
  updatedAt: Date;
}

/** PHIEN_AI. */
export interface AiSessionsRepository {
  findById(id: string, db?: Prisma.TransactionClient): Promise<AiSessionRow | null>;
  /** Sessions of a teacher changed since `since`, newest first. */
  listSince(teacherId: string, since: Date, db?: Prisma.TransactionClient): Promise<AiSessionRow[]>;
  list(teacherId: string, limit: number): Promise<AiSessionRow[]>;
  create(
    data: {
      teacherId: string;
      title: string;
      messages: StoredMessage[];
      turnCount: number;
      /** By the server's Clock, which the quota counts with. */
      at: Date;
    },
    db?: Prisma.TransactionClient,
  ): Promise<AiSessionRow>;
  update(
    id: string,
    data: { messages: StoredMessage[]; turnCount: number; at: Date },
    db?: Prisma.TransactionClient,
  ): Promise<void>;
  rename(id: string, title: string): Promise<void>;
  /** Holds an exclusive lock on the teacher's account: one quota check at a time. */
  lockTeacher(teacherId: string, db: Prisma.TransactionClient): Promise<void>;
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
}

const toRow = (row: {
  id: string;
  teacherId: string;
  title: string;
  messages: unknown;
  turnCount: number;
  createdAt: Date;
  updatedAt: Date;
}): AiSessionRow => ({ ...row, messages: row.messages as StoredMessage[] });

export class PrismaAiSessionsRepository implements AiSessionsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findById(id: string, db: Prisma.TransactionClient = this.prisma) {
    const row = await db.aiSession.findUnique({ where: { id } });
    return row ? toRow(row) : null;
  }

  async listSince(teacherId: string, since: Date, db: Prisma.TransactionClient = this.prisma) {
    const rows = await db.aiSession.findMany({
      where: { teacherId, updatedAt: { gte: since } },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map(toRow);
  }

  async list(teacherId: string, limit: number) {
    const rows = await this.prisma.aiSession.findMany({
      where: { teacherId },
      orderBy: { updatedAt: 'desc' },
      take: limit,
    });
    return rows.map(toRow);
  }

  async create(
    data: {
      teacherId: string;
      title: string;
      messages: StoredMessage[];
      turnCount: number;
      /** By the server's Clock, which the quota counts with. */
      at: Date;
    },
    db: Prisma.TransactionClient = this.prisma,
  ) {
    return toRow(
      await db.aiSession.create({
        data: {
          teacherId: data.teacherId,
          title: data.title,
          turnCount: data.turnCount,
          messages: data.messages as unknown as Prisma.InputJsonValue,
          createdAt: data.at,
          updatedAt: data.at,
        },
      }),
    );
  }

  async update(
    id: string,
    data: { messages: StoredMessage[]; turnCount: number; at: Date },
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await db.aiSession.update({
      where: { id },
      data: {
        messages: data.messages as unknown as Prisma.InputJsonValue,
        turnCount: data.turnCount,
        updatedAt: data.at,
      },
    });
  }

  async rename(id: string, title: string): Promise<void> {
    // The title only: the time of the session is the time of its messages.
    await this.prisma.$executeRaw`UPDATE phien_ai SET tieu_de = ${title} WHERE id = ${id}`;
  }

  async lockTeacher(teacherId: string, db: Prisma.TransactionClient): Promise<void> {
    await db.$queryRaw`SELECT id FROM nguoi_dung WHERE id = ${teacherId} FOR UPDATE`;
  }

  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }
}
