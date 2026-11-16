import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEST_DATABASE_URL, assertTestDatabase } from './test-db';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Creates the test database if needed and brings it up to date with the migrations. */
export default function setup(): void {
  assertTestDatabase(TEST_DATABASE_URL);
  try {
    execSync('npx prisma migrate deploy', {
      cwd: serverDir,
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
      stdio: 'pipe',
    });
  } catch (error) {
    const output = error instanceof Error && 'stderr' in error ? String(error.stderr) : '';
    throw new Error(
      `Could not prepare the test database at ${new URL(TEST_DATABASE_URL).host}. ` +
        `Is MySQL running? (docker compose up -d db)\n${output}`,
      { cause: error },
    );
  }
}
