import type { HealthResponse, ServerTimeResponse } from '@app/shared';
import type { Clock } from '../common/clock';
import type { SystemRepository } from './system.repository';

/** Health of the installation and the server clock (`/api/health`, `/api/time`). */
export class SystemService {
  constructor(
    private readonly repository: SystemRepository,
    private readonly clock: Clock,
  ) {}

  async health(): Promise<HealthResponse> {
    try {
      await this.repository.ping();
      return { status: 'ok', database: 'ok' };
    } catch {
      return { status: 'degraded', database: 'down' };
    }
  }

  time(): ServerTimeResponse {
    const now = this.clock.now();
    return { now: now.toISOString(), epochMs: now.getTime() };
  }
}
