import type { Clock } from './clock';
import type { Prisma } from '../generated/prisma/client';
import type { PrismaClient } from './prisma';

export interface AuditEntry {
  /** Who did it; null for the system itself. */
  actorId: string | null;
  /** Dotted verb such as `user.role.change`. */
  action: string;
  /** Kind of object the action touched, for example `user`. */
  entity: string;
  entityId?: string;
  /** Before/after values or anything else needed to understand the entry later. */
  details?: Record<string, unknown>;
}

/** NHAT_KY (section 8.14): an append-only trail of sensitive actions. */
export interface AuditLog {
  /** Pass `db` to write the entry inside the caller's transaction. */
  record(entry: AuditEntry, db?: Pick<Prisma.TransactionClient, 'auditLog'>): Promise<void>;
}

export function createAuditLog(deps: { prisma: PrismaClient; clock: Clock }): AuditLog {
  return {
    async record(entry, db = deps.prisma) {
      await db.auditLog.create({
        data: {
          actorId: entry.actorId,
          action: entry.action,
          entity: entry.entity,
          entityId: entry.entityId,
          details: entry.details as object | undefined,
          at: deps.clock.now(),
        },
      });
    },
  };
}
