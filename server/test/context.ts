import { FakeClock } from '../src/common/clock';
import { parseEnv } from '../src/common/env';
import { createLogger } from '../src/common/logger';
import { createPrismaClient, type PrismaClient } from '../src/common/prisma';
import { buildContainer, type Container } from '../src/container';
import { TEST_DATABASE_URL, assertTestDatabase } from './test-db';

/** 10:00 on 16/11/2026 in Vietnam. */
export const TEST_NOW = '2026-11-16T03:00:00.000Z';

export interface TestContext {
  container: Container;
  prisma: PrismaClient;
  clock: FakeClock;
  close(): Promise<void>;
}

/** Wires the real services to the test database with a controllable clock and a silent logger. */
export function createTestContext(): TestContext {
  assertTestDatabase(TEST_DATABASE_URL);
  const env = parseEnv({ NODE_ENV: 'test', DATABASE_URL: TEST_DATABASE_URL });
  const prisma = createPrismaClient(env.DATABASE_URL);
  const clock = new FakeClock(TEST_NOW);
  const container = buildContainer({ env, logger: createLogger(env), clock, prisma });
  return { container, prisma, clock, close: () => prisma.$disconnect() };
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
