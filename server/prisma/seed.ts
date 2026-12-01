/**
 * Sample data (section 6.3). Safe to run repeatedly: every row has a fixed id and is upserted.
 *
 *   npm run seed                  university data set
 *   npm run seed:pho-thong        high-school data set
 *   npm run seed -- --if-empty    only when the database has no school yet (first start)
 *   npm run seed -- --without-exam   no class, questions, exam or sessions (end-to-end tests)
 *
 * Sample accounts all use the password `Demo@1234`; running the seed again resets it, and
 * the administrator among them is a public account: the seed refuses to run in production.
 * The university set also has a class of twelve, about forty questions, an exam and three
 * sessions (seed-exam.ts); running it again replaces those and keeps everything else.
 */
import '../src/common/load-env';
import {
  DEFAULT_SYSTEM_NAME,
  DEMO_ACCOUNTS,
  DEMO_PASSWORD,
  type DemoAccount,
  type SchoolType,
} from '@app/shared';
import { hashPassword } from 'better-auth/crypto';
import { parseEnv } from '../src/common/env';
import { createPrismaClient, type PrismaClient } from '../src/common/prisma';
import { seedExam } from './seed-exam';

interface SeedData {
  school: { name: string; type: SchoolType };
  year: { id: string; name: string; start: string; end: string };
  term: { id: string; name: string; start: string; end: string };
  subject: { id: string; code: string; name: string };
}

const UNIVERSITY: SeedData = {
  school: { name: 'Trường Đại học Bách khoa – Đại học Đà Nẵng', type: 'dai_hoc' },
  year: { id: 'seed-nam-hoc-2026', name: '2026–2027', start: '2026-08-01', end: '2027-07-31' },
  term: { id: 'seed-hoc-ky-1', name: 'Học kì 1', start: '2026-08-01', end: '2027-01-17' },
  subject: { id: 'seed-mon-cnpm', code: 'CNPM', name: 'Công nghệ phần mềm' },
};

const HIGH_SCHOOL: SeedData = {
  school: { name: 'Trường THPT Mẫu', type: 'pho_thong' },
  year: { id: 'seed-nam-hoc-2026', name: '2026–2027', start: '2026-09-05', end: '2027-05-31' },
  term: { id: 'seed-hoc-ky-1', name: 'Học kì 1', start: '2026-09-05', end: '2027-01-16' },
  subject: { id: 'seed-mon-toan-10', code: 'TOAN10', name: 'Toán 10' },
};

/** Calendar dates are stored as UTC midnight so they never shift with the timezone. */
const date = (isoDay: string) => new Date(`${isoDay}T00:00:00.000Z`);

async function seed(prisma: PrismaClient, data: SeedData): Promise<void> {
  const school = { schoolName: data.school.name, schoolType: data.school.type };
  await prisma.schoolConfig.upsert({
    where: { id: 'default' },
    create: { id: 'default', systemName: DEFAULT_SYSTEM_NAME, ...school },
    update: school,
  });

  const year = {
    name: data.year.name,
    startDate: date(data.year.start),
    endDate: date(data.year.end),
  };
  await prisma.academicYear.upsert({
    where: { id: data.year.id },
    create: { id: data.year.id, ...year },
    update: year,
  });

  const term = {
    academicYearId: data.year.id,
    name: data.term.name,
    startDate: date(data.term.start),
    endDate: date(data.term.end),
    status: 'dang_hoc' as const,
  };
  await prisma.term.upsert({
    where: { id: data.term.id },
    create: { id: data.term.id, ...term },
    update: term,
  });

  const subject = { code: data.subject.code, name: data.subject.name };
  await prisma.subject.upsert({
    where: { id: data.subject.id },
    create: { id: data.subject.id, ...subject },
    update: subject,
  });

  // One hash for all: the sample accounts share the same password.
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const ids = new Map<string, string>();
  for (const account of DEMO_ACCOUNTS[data.school.type]) {
    ids.set(account.email, await seedAccount(prisma, account, passwordHash));
  }

  // The class, questions, exam and sessions are for the university data set (section 6.3).
  if (data.school.type === 'dai_hoc' && !process.argv.includes('--without-exam')) {
    const accounts = DEMO_ACCOUNTS.dai_hoc;
    await seedExam(
      prisma,
      {
        subjectId: data.subject.id,
        termId: data.term.id,
        teacherId: ids.get(accounts.find((a) => a.role === 'nguoi_day')!.email)!,
        learnerIds: accounts.filter((a) => a.role === 'nguoi_hoc').map((a) => ids.get(a.email)!),
      },
      new Date(),
    );
  }
}

/** A ready-to-use account: verified address, password sign-in (the shape Better Auth writes). */
async function seedAccount(
  prisma: PrismaClient,
  account: DemoAccount,
  passwordHash: string,
): Promise<string> {
  const profile = {
    name: account.name,
    role: account.role,
    emailVerified: true,
    code: account.code ?? null,
    homeClass: account.homeClass ?? null,
    birthDate: account.birthDate ? date(account.birthDate) : null,
  };
  const user = await prisma.user.upsert({
    where: { email: account.email },
    create: { email: account.email, ...profile },
    update: profile,
  });
  await prisma.account.upsert({
    where: { providerId_accountId: { providerId: 'credential', accountId: user.id } },
    create: {
      userId: user.id,
      providerId: 'credential',
      accountId: user.id,
      password: passwordHash,
    },
    update: { password: passwordHash },
  });
  return user.id;
}

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed sample accounts with a public password in production.');
  process.exit(1);
}

const data = process.argv.includes('--pho-thong') ? HIGH_SCHOOL : UNIVERSITY;
const prisma = createPrismaClient(parseEnv(process.env).DATABASE_URL);

try {
  if (process.argv.includes('--if-empty') && (await prisma.schoolConfig.count()) > 0) {
    console.log('Seed skipped: the database already has a school configuration.');
  } else {
    await seed(prisma, data);
    console.log(
      `Seeded: ${data.school.name} · ${data.year.name} · ${data.term.name} · ${data.subject.name}`,
    );
    console.log(
      `Sample accounts (password ${DEMO_PASSWORD}): ` +
        DEMO_ACCOUNTS[data.school.type].map((account) => account.email).join(', '),
    );
  }
} finally {
  await prisma.$disconnect();
}
