import type { Clock } from './common/clock';
import type { Env } from './common/env';
import type { Logger } from './common/logger';
import type { PrismaClient } from './common/prisma';
import { createSystemRepository } from './system/system.repository';
import { createSystemService, type SystemService } from './system/system.service';

export interface BaseDeps {
  env: Env;
  logger: Logger;
  clock: Clock;
  prisma: PrismaClient;
}

/** Everything the HTTP and socket layers need. Modules reach each other only through services. */
export interface Container extends BaseDeps {
  system: SystemService;
}

/** Composition root: the only place where repositories and services are wired together. */
export function buildContainer(base: BaseDeps): Container {
  const system = createSystemService({
    repository: createSystemRepository(base.prisma),
    clock: base.clock,
  });

  return { ...base, system };
}
