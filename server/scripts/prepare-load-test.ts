/**
 * Prepares a load test (US-52, k6): 100 learners with consent in one class of the sample
 * teacher, and a proctored session for synthetic evidence, open now for two hours.
 *
 *   npm run seed                                  # the sample data first
 *   npx tsx server/scripts/prepare-load-test.ts   # prints the session id for k6
 *
 * Accounts are `tai001@demo.local` … `tai100@demo.local`, password `Demo@1234`. Refuses to run
 * in production: the accounts share a public password.
 */
import '../src/common/load-env';
import {
  CONSENT_VERSION,
  DEFAULT_SESSION_CONFIG,
  DEMO_PASSWORD,
  type SessionConfig,
} from '@app/shared';
import { hashPassword } from 'better-auth/crypto';
import { parseEnv } from '../src/common/env';
import { createPrismaClient } from '../src/common/prisma';
import type { Prisma } from '../src/generated/prisma/client';

const LEARNERS = Number(process.env.LOAD_LEARNERS ?? 100);
const CLASS_ID = 'tai-lop';
const SESSION_ID = 'tai-ca-thi';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to create load-test accounts with a public password in production.');
  process.exit(1);
}

const prisma = createPrismaClient(parseEnv(process.env).DATABASE_URL);
try {
  const teacher = await prisma.user.findUniqueOrThrow({ where: { email: 'giangvien@demo.local' } });
  const exam = await prisma.exam.findUniqueOrThrow({ where: { id: 'seed-de-giua-ki' } });
  const term = await prisma.term.findUniqueOrThrow({ where: { id: 'seed-hoc-ky-1' } });
  const password = await hashPassword(DEMO_PASSWORD);
  const now = new Date();

  await prisma.attempt.deleteMany({ where: { examSessionId: SESSION_ID } });
  await prisma.examSession.deleteMany({ where: { id: SESSION_ID } });
  await prisma.classroom.upsert({
    where: { id: CLASS_ID },
    create: {
      id: CLASS_ID,
      termId: term.id,
      subjectId: exam.subjectId,
      teacherId: teacher.id,
      name: 'Lớp thử tải',
      joinCode: 'TAI00001',
    },
    update: {},
  });

  for (let n = 1; n <= LEARNERS; n += 1) {
    const email = `tai${String(n).padStart(3, '0')}@demo.local`;
    const user = await prisma.user.upsert({
      where: { email },
      create: { email, name: `Người thử tải ${n}`, emailVerified: true, role: 'nguoi_hoc' },
      update: {},
    });
    await prisma.account.upsert({
      where: { providerId_accountId: { providerId: 'credential', accountId: user.id } },
      create: { userId: user.id, providerId: 'credential', accountId: user.id, password },
      update: { password },
    });
    if (!(await prisma.consent.findFirst({ where: { learnerId: user.id, withdrawnAt: null } }))) {
      await prisma.consent.create({
        data: {
          learnerId: user.id,
          grantedBy: 'ban_than',
          method: 'man_hinh',
          grantedAt: now,
          contentVersion: CONSENT_VERSION,
        },
      });
    }
    await prisma.classroomMember.upsert({
      where: { classroomId_learnerId: { classroomId: CLASS_ID, learnerId: user.id } },
      create: { classroomId: CLASS_ID, learnerId: user.id },
      update: {},
    });
  }

  // The isolated run uploads synthetic JPEGs. No real camera or participant is involved.
  const config: SessionConfig = {
    ...DEFAULT_SESSION_CONFIG,
    proctoring: {
      ...DEFAULT_SESSION_CONFIG.proctoring,
      camera: process.env.LOAD_PHOTO ? 'bat_buoc_may_tinh' : 'tat',
    },
  };
  await prisma.examSession.create({
    data: {
      id: SESSION_ID,
      examId: exam.id,
      classroomId: CLASS_ID,
      title: 'Ca thi thử tải',
      openAt: new Date(now.getTime() - 60_000),
      closeAt: new Date(now.getTime() + 2 * 3_600_000),
      durationMinutes: 45,
      config: config as unknown as Prisma.InputJsonValue,
      assignNotified: true,
      openSoonNotified: true,
      createdById: teacher.id,
    },
  });
  console.log(`Ready: ${LEARNERS} learners, session ${SESSION_ID}`);
} finally {
  await prisma.$disconnect();
}
