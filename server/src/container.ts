import { DEFAULT_TIMEZONE } from '@app/shared';
import {
  QuestionValidator,
  MAX_IMPORT_QUESTIONS,
  TextQuestionReader,
  FAILED_ATTEMPT_WINDOW_MINUTES,
  FAILED_JOIN_WINDOW_MINUTES,
  MAX_FAILED_ATTEMPTS,
  MAX_FAILED_JOINS,
} from '@app/shared';
import { PrismaAcademicRepository } from './academic/academic.repository';
import type { AiProvider } from './ai/ai-provider';
import { AiQuestionMapper } from './ai/ai-question-mapper';
import { PrismaAiSessionsRepository } from './ai/ai-sessions.repository';
import { AiService } from './ai/ai.service';
import { availableProviders } from './ai/create-provider';
import { SwitchableAiProvider } from './ai/switchable-provider';
import { AcademicService } from './academic/academic.service';
import { InMemoryAttemptLimiter } from './auth/attempt-limiter';
import { AuthGateway, CLAIM_TTL_SECONDS } from './auth/auth.gateway';
import { PrismaAuthRepository } from './auth/auth.repository';
import { AuthService } from './auth/auth.service';
import { createAuth } from './auth/better-auth';
import { InMemorySignUpClaims, type SignUpClaims } from './auth/sign-up-claims';
import { PrismaClassesRepository } from './classes/classes.repository';
import { ClassesService } from './classes/classes.service';
import { RandomJoinCodeGenerator } from './classes/join-code';
import { XlsxSheetReader } from './common/workbook';
import { PrismaAuditLog, type AuditLog } from './common/audit';
import { Authz } from './common/authz';
import type { Clock } from './common/clock';
import type { Env } from './common/env';
import type { Logger } from './common/logger';
import type { PrismaClient } from './common/prisma';
import { CryptoRandom, LockedShuffle } from './common/shuffle';
import { PrismaExamsRepository } from './exams/exams.repository';
import { PrismaDraftsRepository } from './imports/drafts.repository';
import { DraftsService } from './imports/drafts.service';
import { ImportsService } from './imports/imports.service';
import { QuestionTemplate } from './imports/question-template';
import { SheetQuestionReader } from './imports/sheet-question-reader';
import { MammothWordExtractor } from './imports/word-reader';
import { ExamsService } from './exams/exams.service';
import { PrismaAttemptsRepository } from './attempts/attempts.repository';
import { AttemptsService } from './attempts/attempts.service';
import { Grader } from './attempts/grading/grader';
import { PermutationBuilder } from './attempts/permutation';
import { ResultsService } from './attempts/results.service';
import { PrismaSessionsRepository } from './exams/sessions.repository';
import { SessionsService } from './exams/sessions.service';
import { createMailer, type Mailer } from './notify/mailer';
import { createSmsSender, type SmsSender } from './notify/sms';
import { PrismaNotificationsRepository } from './notifications/notifications.repository';
import { NotificationsService } from './notifications/notifications.service';
import { AnswerScrambler } from './questions/answer-scrambler';
import { PrismaQuestionsRepository } from './questions/questions.repository';
import { QuestionsService } from './questions/questions.service';
import { AttemptQueue } from './proctoring/attempt-queue';
import { EventBudget } from './proctoring/event-budget';
import { MonitorFeed } from './proctoring/monitor-feed';
import { DeletionService } from './deletion/deletion.service';
import { ConsentService } from './consent/consent.service';
import { PrismaConsentRepository } from './consent/consent.repository';
import { DiskEvidenceStore, type EvidenceStore } from './proctoring/evidence-store';
import { EvidenceService } from './proctoring/evidence.service';
import { MonitorService } from './proctoring/monitor.service';
import { TeacherActionsService } from './proctoring/teacher-actions.service';
import { TeacherAlerts } from './proctoring/teacher-alerts';
import { createPushSender, type PushSender } from './push/push-sender';
import { PrismaPushRepository } from './push/push.repository';
import { PushService } from './push/push.service';
import { PrismaProctoringRepository } from './proctoring/proctoring.repository';
import { UrlSigner } from './proctoring/url-signer';
import { ProctoringService } from './proctoring/proctoring.service';
import { ViolationStateMachine } from './proctoring/violation-state-machine';
import { SocketRelay } from './realtime/relay';
import { OncePerDay } from './scheduler/once-per-day';
import { Scheduler } from './scheduler/scheduler';
import { ReportsService } from './reports/reports.service';
import { ResultsWorkbook } from './reports/results-workbook';
import { SessionReportBuilder } from './reports/session-report';
import { PrismaAuditReader, PrismaSettingsRepository } from './settings/settings.repository';
import { SettingsService } from './settings/settings.service';
import { PrismaSystemRepository } from './system/system.repository';
import { SystemService } from './system/system.service';

export interface BaseDeps {
  env: Env;
  logger: Logger;
  clock: Clock;
  prisma: PrismaClient;
  /** Outgoing e-mail and SMS; built from the environment unless a test supplies its own. */
  mailer?: Mailer;
  sms?: SmsSender;
  /** Web Push; built from the VAPID keys of the environment unless a test supplies its own. */
  pushSender?: PushSender;
  /** The AI assistant's provider; built from AI_PROVIDER unless a test supplies its own. */
  aiProvider?: AiProvider;
  /** Evidence photos; on disk under UPLOAD_DIR unless a test supplies its own. */
  evidenceStore?: EvidenceStore;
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
  exams: ExamsService;
  /** The background loop; server.ts starts it, tests call `tick()`. */
  scheduler: Scheduler;
  attempts: AttemptsService;
  proctoring: ProctoringService;
  evidence: EvidenceService;
  consent: ConsentService;
  deletion: DeletionService;
  monitor: MonitorService;
  teacherActions: TeacherActionsService;
  push: PushService;
  results: ResultsService;
  reports: ReportsService;
  settings: SettingsService;
  notifications: NotificationsService;
  /** Attached to the Socket.IO server once it exists (server.ts). */
  realtime: SocketRelay;
  sessions: SessionsService;
  questions: QuestionsService;
  imports: ImportsService;
  drafts: DraftsService;
  ai: AiService;
  signUpClaims: SignUpClaims;
}

/** Composition root: the only place where repositories and services are wired together. */
export function buildContainer(base: BaseDeps): Container {
  const { env, logger, clock, prisma } = base;
  const mailer = base.mailer ?? createMailer(env, logger);
  const sms = base.sms ?? createSmsSender(env, logger);

  const realtime = new SocketRelay();
  const notifications = new NotificationsService(
    new PrismaNotificationsRepository(prisma),
    realtime,
    mailer,
    clock,
    logger,
    env.APP_URL,
  );

  const system = new SystemService(new PrismaSystemRepository(prisma), clock);
  const audit = new PrismaAuditLog(prisma, clock);
  const academic = new AcademicService(new PrismaAcademicRepository(prisma), audit);

  const authRepository = new PrismaAuthRepository(prisma);
  const betterAuth = createAuth({
    env,
    logger,
    prisma,
    mailer,
    sms,
    academic,
    repository: authRepository,
  });
  const limiter = new InMemoryAttemptLimiter(
    clock,
    MAX_FAILED_ATTEMPTS,
    FAILED_ATTEMPT_WINDOW_MINUTES * 60_000,
  );
  const auth = new AuthService(betterAuth, env, clock, authRepository, academic, audit, limiter);
  const signUpClaims = new InMemorySignUpClaims(clock, CLAIM_TTL_SECONDS * 1000);
  const authGateway = new AuthGateway(
    betterAuth,
    env,
    limiter,
    signUpClaims,
    authRepository,
    realtime,
  );
  const authz = new Authz(auth.authenticate);

  const classes = new ClassesService(
    new PrismaClassesRepository(prisma),
    academic,
    auth,
    new InMemoryAttemptLimiter(clock, MAX_FAILED_JOINS, FAILED_JOIN_WINDOW_MINUTES * 60_000),
    clock,
    new XlsxSheetReader(),
    new RandomJoinCodeGenerator(),
  );

  const questions = new QuestionsService(
    new PrismaQuestionsRepository(prisma),
    audit,
    clock,
    new QuestionValidator(),
    new AnswerScrambler(),
  );

  const imports = new ImportsService(
    new TextQuestionReader(),
    new SheetQuestionReader(),
    new MammothWordExtractor(),
    new XlsxSheetReader({
      maxRows: MAX_IMPORT_QUESTIONS + 100,
      tooLargeMessage: 'File Excel quá lớn so với một bộ đề.',
    }),
    new QuestionTemplate(),
  );

  const exams = new ExamsService(
    new PrismaExamsRepository(prisma),
    questions,
    clock,
    new LockedShuffle(new CryptoRandom()),
  );
  const drafts = new DraftsService(
    new PrismaDraftsRepository(prisma),
    imports,
    questions,
    exams,
    new QuestionValidator(),
    clock,
  );
  // Q3 (US-51): an administrator picks among the providers this server has keys for.
  const aiProviders = availableProviders(env);
  const settings = new SettingsService(
    new PrismaSettingsRepository(prisma),
    new PrismaAuditReader(prisma),
    audit,
    {
      available: [...aiProviders.keys()],
      initial: { provider: env.AI_PROVIDER, dailyLimit: env.AI_DAILY_LIMIT_PER_TEACHER },
    },
  );
  const ai = new AiService(
    base.aiProvider ??
      new SwitchableAiProvider(
        aiProviders,
        async () => (await settings.aiSettings()).provider,
        env.AI_FALLBACK_PROVIDER,
        logger,
      ),
    new PrismaAiSessionsRepository(prisma),
    drafts,
    academic,
    new QuestionValidator(),
    new AiQuestionMapper(),
    clock,
    logger,
    { current: () => settings.aiSettings() },
  );

  const sessions = new SessionsService(
    new PrismaSessionsRepository(prisma),
    exams,
    classes,
    academic,
    audit,
    clock,
    notifications,
    settings,
  );

  const push = new PushService(
    new PrismaPushRepository(prisma),
    base.pushSender ?? createPushSender(env, logger),
    logger,
  );
  const feed = new MonitorFeed(realtime);
  const consent = new ConsentService(
    new PrismaConsentRepository(prisma),
    academic,
    mailer,
    env.APP_URL,
    clock,
  );
  const attempts = new AttemptsService(
    new PrismaAttemptsRepository(prisma),
    sessions,
    exams,
    new PermutationBuilder(),
    new Grader(),
    consent,
    clock,
    feed,
  );

  const proctoring = new ProctoringService(
    new PrismaProctoringRepository(prisma),
    attempts,
    {
      attempt: new EventBudget(clock, 30),
      user: new EventBudget(clock, 60),
      heartbeat: new EventBudget(clock, 12),
    },
    new ViolationStateMachine(),
    new AttemptQueue(),
    realtime,
    feed,
    new TeacherAlerts(sessions, classes, notifications, push, logger),
    clock,
  );

  const monitor = new MonitorService(
    new PrismaProctoringRepository(prisma),
    sessions,
    classes,
    attempts,
    exams,
    clock,
  );

  const evidence = new EvidenceService(
    new PrismaProctoringRepository(prisma),
    attempts,
    sessions,
    base.evidenceStore ?? new DiskEvidenceStore(env.UPLOAD_DIR),
    new UrlSigner(env.BETTER_AUTH_SECRET, clock),
    clock,
  );

  const deletion = new DeletionService({
    // A class with many sessions takes longer than Prisma's default of 5 seconds.
    transaction: (work) => prisma.$transaction(work, { timeout: 60_000 }),
    auth,
    classes,
    exams,
    sessions,
    attempts,
    questions,
    drafts,
    evidence,
    audit,
    realtime,
    logger,
  });

  const teacherActions = new TeacherActionsService(
    new PrismaProctoringRepository(prisma),
    attempts,
    sessions,
    audit,
    realtime,
    feed,
    clock,
  );

  const results = new ResultsService(
    new PrismaAttemptsRepository(prisma),
    sessions,
    exams,
    new PermutationBuilder(),
    clock,
  );

  const reports = new ReportsService(
    sessions,
    classes,
    exams,
    attempts,
    monitor,
    academic,
    new SessionReportBuilder(),
    new ResultsWorkbook(),
  );

  // Once a day (section 8.5, step 4); the day as at the school.
  const deleteEndedPhotos = new OncePerDay(DEFAULT_TIMEZONE, clock, (onError) =>
    evidence.deleteOfEndedTerms(onError),
  );
  const scheduler = new Scheduler(
    [
      { name: 'session notices', run: (onError) => sessions.sendDueNotices(onError) },
      { name: 'overdue attempts', run: (onError) => attempts.submitOverdue(onError) },
      { name: 'lost signals', run: () => proctoring.detectLostSignals() },
      {
        name: 'photos of ended terms',
        run: (onError) => deleteEndedPhotos.run(onError),
      },
    ],
    logger,
  );

  return {
    ...base,
    scheduler,
    results,
    reports,
    settings,
    exams,
    attempts,
    proctoring,
    evidence,
    consent,
    deletion,
    monitor,
    teacherActions,
    push,
    sessions,
    notifications,
    realtime,
    mailer,
    sms,
    system,
    academic,
    audit,
    auth,
    authGateway,
    authz,
    classes,
    questions,
    imports,
    drafts,
    ai,
    signUpClaims,
  };
}
