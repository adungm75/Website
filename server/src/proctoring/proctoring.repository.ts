import type { BrowserType } from '@app/shared';
import type { PrismaClient } from '../common/prisma';
import type { Prisma } from '../generated/prisma/client';

/** One raw event from the browser, as stored in `VI_PHAM.chi_tiet.events`. */
export interface RawEvent {
  type: BrowserType;
  /** The device's own time; the server dates the event by its clock. */
  clientAt: string;
  [detail: string]: string;
}

/** VI_PHAM. */
export interface ProctoringRepository {
  /** Stores an event that is recorded but not counted (counting comes with US-32). */
  recordUncounted(
    attemptId: string,
    data: { type: BrowserType; occurredAt: Date; event: RawEvent },
  ): Promise<void>;
}

export class PrismaProctoringRepository implements ProctoringRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async recordUncounted(
    attemptId: string,
    data: { type: BrowserType; occurredAt: Date; event: RawEvent },
  ): Promise<void> {
    await this.prisma.violation.create({
      data: {
        attemptId,
        type: data.type,
        counted: false,
        level: null,
        occurredAt: data.occurredAt,
        details: { events: [data.event] } as unknown as Prisma.InputJsonValue,
      },
    });
  }
}
