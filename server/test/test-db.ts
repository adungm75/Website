import type { PrismaClient } from '../src/common/prisma';

/**
 * API tests run against a separate MySQL database so they can wipe tables freely.
 * Start MySQL first (`docker compose up -d db`, or dev.cmd on Windows without Docker).
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'mysql://app:app@localhost:3306/thi_trac_nghiem_test';

/** Refuses to touch anything that is not clearly a test database. */
export function assertTestDatabase(url: string): void {
  const database = new URL(url).pathname.slice(1);
  if (!database.endsWith('_test')) {
    throw new Error(
      `Refusing to run tests against "${database}": the database name must end with "_test".`,
    );
  }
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
