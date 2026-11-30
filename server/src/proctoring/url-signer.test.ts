import { describe, expect, it } from 'vitest';
import { FakeClock } from '../common/clock';
import { UrlSigner } from './url-signer';

const clock = new FakeClock('2026-12-01T01:00:00.000Z');
const signer = new UrlSigner('a secret long enough for a test', clock);

describe('UrlSigner (US-39 criterion 4)', () => {
  it('accepts its own signature until it expires, 10 minutes later', () => {
    clock.set('2026-12-01T01:00:00.000Z');
    const link = signer.sign('vp1', 10 * 60_000);
    expect(link.expiresAt).toEqual(new Date('2026-12-01T01:10:00.000Z'));
    expect(signer.verify('vp1', link.exp, link.sig)).toBe(true);
    clock.set('2026-12-01T01:09:59.000Z');
    expect(signer.verify('vp1', link.exp, link.sig)).toBe(true);
    clock.set('2026-12-01T01:10:00.000Z');
    expect(signer.verify('vp1', link.exp, link.sig)).toBe(false);
  });

  it('refuses a signature of another id, a moved expiry, a forged or malformed one', () => {
    clock.set('2026-12-01T01:00:00.000Z');
    const link = signer.sign('vp1', 10 * 60_000);
    expect(signer.verify('vp2', link.exp, link.sig)).toBe(false);
    expect(signer.verify('vp1', String(Number(link.exp) + 3_600_000), link.sig)).toBe(false);
    expect(signer.verify('vp1', link.exp, 'x'.repeat(link.sig.length))).toBe(false);
    expect(signer.verify('vp1', link.exp, '')).toBe(false);
    expect(signer.verify('vp1', 'soon', link.sig)).toBe(false);
    expect(new UrlSigner('another secret', clock).verify('vp1', link.exp, link.sig)).toBe(false);
  });
});
