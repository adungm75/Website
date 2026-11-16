import { FAILED_ATTEMPT_WINDOW_MINUTES } from '@app/shared';
import { FakeClock } from '../src/common/clock';
import { parseEnv } from '../src/common/env';
import { createLogger } from '../src/common/logger';
import { createPrismaClient, type PrismaClient } from '../src/common/prisma';
import { buildContainer, type Container } from '../src/container';
import type { MailMessage } from '../src/notify/mailer';
import type { SmsMessage } from '../src/notify/sms';
import { TEST_DATABASE_URL, assertTestDatabase } from './test-db';

/** 10:00 on 16/11/2026 in Vietnam. */
export const TEST_NOW = '2026-11-16T03:00:00.000Z';

export interface TestContext {
  container: Container;
  prisma: PrismaClient;
  clock: FakeClock;
  /** E-mails the system tried to send, oldest first. */
  mail: MailMessage[];
  /** Text messages the system tried to send, oldest first. */
  sms: SmsMessage[];
  /** Call in `beforeEach`: empty database, empty outboxes, no lock-outs left from other tests. */
  reset(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Wires the real services to the test database with a controllable clock, a silent logger and
 * in-memory outboxes instead of SMTP and SMS. `envOverrides` adds settings such as OAuth keys.
 */
export function createTestContext(envOverrides: Record<string, string> = {}): TestContext {
  assertTestDatabase(TEST_DATABASE_URL);
  const env = parseEnv({ NODE_ENV: 'test', DATABASE_URL: TEST_DATABASE_URL, ...envOverrides });
  const prisma = createPrismaClient(env.DATABASE_URL);
  const clock = new FakeClock(TEST_NOW);
  const mail: MailMessage[] = [];
  const sms: SmsMessage[] = [];
  const container = buildContainer({
    env,
    // Always the silent test logger, also when a test overrides NODE_ENV.
    logger: createLogger({ NODE_ENV: 'test' }),
    clock,
    prisma,
    mailer: {
      async send(message) {
        mail.push(message);
      },
    },
    sms: {
      async send(message) {
        sms.push(message);
      },
    },
  });
  return {
    container,
    prisma,
    clock,
    mail,
    sms,
    async reset() {
      await resetDatabase(prisma);
      mail.length = 0;
      sms.length = 0;
      // Failed sign-in attempts are remembered per e-mail address or phone number; moving past
      // the window keeps one test's wrong passwords from locking out the next test.
      clock.advance(FAILED_ATTEMPT_WINDOW_MINUTES * 60_000);
    },
    close: () => prisma.$disconnect(),
  };
}

let tableNames: string[] | undefined;

/** Empties every table so each test starts from a known state. */
export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  if (!tableNames) {
    const rows = await prisma.$queryRaw<{ name: string }[]>`
      SELECT TABLE_NAME AS name FROM information_schema.tables
      WHERE table_schema = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
    tableNames = rows.map((row) => row.name);
  }
  const tables = tableNames;
  // DELETE instead of TRUNCATE: on nearly empty tables it is far faster, and no table uses
  // AUTO_INCREMENT. One transaction = one connection, so the FOREIGN_KEY_CHECKS switch holds.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    for (const name of tables) {
      await tx.$executeRawUnsafe(`DELETE FROM \`${name}\``);
    }
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  });
}
