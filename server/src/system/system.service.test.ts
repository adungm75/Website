import { describe, expect, it } from 'vitest';
import { FakeClock } from '../common/clock';
import { createSystemService } from './system.service';

const clock = new FakeClock('2026-11-16T03:00:00.000Z');

describe('system service', () => {
  it('reports ok when the database answers', async () => {
    const service = createSystemService({ repository: { ping: async () => {} }, clock });
    expect(await service.health()).toEqual({ status: 'ok', database: 'ok' });
  });

  it('reports degraded instead of throwing when the database is unreachable', async () => {
    const service = createSystemService({
      repository: {
        ping: async () => {
          throw new Error('connect ECONNREFUSED');
        },
      },
      clock,
    });
    expect(await service.health()).toEqual({ status: 'degraded', database: 'down' });
  });

  it('reads the time from the injected clock', () => {
    const service = createSystemService({ repository: { ping: async () => {} }, clock });
    expect(service.time()).toEqual({
      now: '2026-11-16T03:00:00.000Z',
      epochMs: Date.UTC(2026, 10, 16, 3, 0, 0),
    });
  });
});
