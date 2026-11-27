import {
  FAILED_ATTEMPT_WINDOW_MINUTES,
  FAILED_JOIN_WINDOW_MINUTES,
  MAX_FAILED_ATTEMPTS,
  MAX_FAILED_JOINS,
} from '@app/shared';
import { createAcademicRepository } from './academic/academic.repository';
import { createAcademicService, type AcademicService } from './academic/academic.service';
import { createAttemptLimiter } from './auth/attempt-limiter';
import { CLAIM_TTL_SECONDS, createAuthGateway, type AuthGateway } from './auth/auth.gateway';
import { createAuthRepository } from './auth/auth.repository';
import { createAuthService, type AuthService } from './auth/auth.service';
import { createAuth } from './auth/better-auth';
import { createSignUpClaims, type SignUpClaims } from './auth/sign-up-claims';
import { createClassesRepository } from './classes/classes.repository';
import { createClassesService, type ClassesService } from './classes/classes.service';
import { createAuditLog, type AuditLog } from './common/audit';
import { createAuthz, type Authz } from './common/authz';
import type { Clock } from './common/clock';
import type { Env } from './common/env';
import type { Logger } from './common/logger';
import type { PrismaClient } from './common/prisma';
import { createMailer, type Mailer } from './notify/mailer';
import { createSmsSender, type SmsSender } from './notify/sms';
import { createSystemRepository } from './system/system.repository';
import { createSystemService, type SystemService } from './system/system.service';

export interface BaseDeps {
  env: Env;
  logger: Logger;
  clock: Clock;
  prisma: PrismaClient;
  /** Outgoing e-mail and SMS; built from the environment unless a test supplies its own. */
  mailer?: Mailer;
  sms?: SmsSender;
}

/** Everything the HTTP and socket layers need. Modules reach each other only through services. */
export interface Container extends BaseDeps {
  system: SystemService;
  academic: AcademicService;
  audit: AuditLog;
  auth: AuthService;
  authGateway: AuthGateway;
  authz: Authz;
  classes: ClassesService;
  signUpClaims: SignUpClaims;
}

/** Composition root: the only place where repositories and services are wired together. */
export function buildContainer(base: BaseDeps): Container {
  const { env, logger, clock, prisma } = base;
  const mailer = base.mailer ?? createMailer(env, logger);
  const sms = base.sms ?? createSmsSender(env, logger);

  const system = createSystemService({ repository: createSystemRepository(prisma), clock });
  const audit = createAuditLog({ prisma, clock });
  const academic = createAcademicService({ repository: createAcademicRepository(prisma), audit });

  const authRepository = createAuthRepository(prisma);
  const betterAuth = createAuth({
    env,
    logger,
    prisma,
    mailer,
    sms,
    academic,
    repository: authRepository,
  });
  const limiter = createAttemptLimiter({
    clock,
    maxFailures: MAX_FAILED_ATTEMPTS,
    windowMs: FAILED_ATTEMPT_WINDOW_MINUTES * 60_000,
  });
  const auth = createAuthService({
    auth: betterAuth,
    env,
    clock,
    repository: authRepository,
    academic,
    audit,
    limiter,
  });
  const signUpClaims = createSignUpClaims({ clock, ttlMs: CLAIM_TTL_SECONDS * 1000 });
  const authGateway = createAuthGateway({
    auth: betterAuth,
    env,
    claims: signUpClaims,
    limiter,
    repository: authRepository,
  });
  const authz = createAuthz(auth.authenticate);

  const classes = createClassesService({
    repository: createClassesRepository(prisma),
    academic,
    accounts: auth,
    clock,
    limiter: createAttemptLimiter({
      clock,
      maxFailures: MAX_FAILED_JOINS,
      windowMs: FAILED_JOIN_WINDOW_MINUTES * 60_000,
    }),
  });

  return {
    ...base,
    mailer,
    sms,
    system,
    academic,
    audit,
    auth,
    authGateway,
    authz,
    classes,
    signUpClaims,
  };
}
