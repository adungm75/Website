/**
 * Prepares the database of the end-to-end tests: applies the migrations, empties every table
 * and seeds the sample data, so each Playwright run starts from the same state.
 *
 *   npm run db:e2e -w @app/server
 *
 * The end-to-end tests write data (accounts, roles, later exams), so they never share a
 * database with development: only a database whose name ends with "_e2e" is accepted.
 */
import { execSync } from 'node:child_process';
import { createPrismaClient } from '../src/common/prisma';
import { resetDatabase } from '../test/test-db';

const url = process.env.E2E_DATABASE_URL ?? 'mysql://app:app@localhost:3306/thi_trac_nghiem_e2e';
const database = new URL(url).pathname.slice(1);
if (!database.endsWith('_e2e')) {
  throw new Error(`Refusing to reset "${database}": the database name must end with "_e2e".`);
}

const env = { ...process.env, DATABASE_URL: url, PRISMA_HIDE_UPDATE_MESSAGE: '1' };

execSync('npx prisma migrate deploy', { env, stdio: 'inherit' });

const prisma = createPrismaClient(url);
try {
  await resetDatabase(prisma);
} finally {
  await prisma.$disconnect();
}

// Accounts and the academic year only: each scenario makes the classes and sessions it needs,
// and the sample ones would show up in its lists.
execSync('npx tsx prisma/seed.ts --without-exam', { env, stdio: 'inherit' });
