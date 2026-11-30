import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Clock } from '../common/clock';

/**
 * Signed, short-lived links (section 8.10: evidence photos, 10 minutes). The signature is an
 * HMAC of the id and the expiry, so neither can be changed; nothing is stored. The key is
 * derived from the server's secret, so links are not valid on another installation.
 */
export class UrlSigner {
  private readonly key: Buffer;

  constructor(
    secret: string,
    private readonly clock: Clock,
  ) {
    this.key = createHmac('sha256', secret).update('evidence-link').digest();
  }

  sign(id: string, ttlMs: number): { exp: string; sig: string; expiresAt: Date } {
    const expiresAt = new Date(this.clock.now().getTime() + ttlMs);
    const exp = String(expiresAt.getTime());
    return { exp, sig: this.signature(id, exp), expiresAt };
  }

  verify(id: string, exp: string, sig: string): boolean {
    if (!/^\d{1,15}$/.test(exp) || Number(exp) <= this.clock.now().getTime()) return false;
    const expected = Buffer.from(this.signature(id, exp));
    const given = Buffer.from(sig);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  private signature(id: string, exp: string): string {
    return createHmac('sha256', this.key).update(`${id}.${exp}`).digest('base64url');
  }
}
