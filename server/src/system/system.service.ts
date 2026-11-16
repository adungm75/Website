import type { HealthResponse, ServerTimeResponse } from '@app/shared';
import type { Clock } from '../common/clock';
import type { SystemRepository } from './system.repository';

export interface SystemService {
  health(): Promise<HealthResponse>;
  time(): ServerTimeResponse;
}

export function createSystemService(deps: {
  repository: SystemRepository;
  clock: Clock;
}): SystemService {
  return {
    async health() {
      try {
        await deps.repository.ping();
        return { status: 'ok', database: 'ok' };
      } catch {
        return { status: 'degraded', database: 'down' };
      }
    },

    time() {
      const now = deps.clock.now();
      return { now: now.toISOString(), epochMs: now.getTime() };
    },
  };
}
