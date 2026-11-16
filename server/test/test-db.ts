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
