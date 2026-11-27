import type { Clock } from '../common/clock';

/** A sign-up waiting for its mailed code, kept apart from the account until then (ADR 0008). */
export interface SignUpClaim {
  /** SHA-256 of the random token in the cookie of the browser that signed up. */
  tokenHash: string;
  passwordHash: string;
  name: string;
  /** A row from a class list keeps the name the school gave it. */
  keepName: boolean;
}

export interface SignUpClaims {
  save(email: string, claim: SignUpClaim): void;
  /** Removes every claim on an address and returns those that have not expired. */
  take(email: string): SignUpClaim[];
  /** Addresses with claims currently kept. */
  size(): number;
  /** Forgets every claim (tests start from a clean state). */
  clear(): void;
}

/** Addresses kept at most; past it the oldest goes, so a flood of sign-ups cannot fill memory. */
const MAX_ADDRESSES = 10_000;

/**
 * Claims live in memory, like the failed-attempt counters: the system runs as one server
 * process (section 8.5). A restart drops them, which only means the next confirmed code keeps
 * no password: the person is signed in by the code and sets one again.
 */
export class InMemorySignUpClaims implements SignUpClaims {
  // A Map keeps insertion order, so its first key is the address waiting longest.
  private readonly claims = new Map<string, { claim: SignUpClaim; expiresAt: number }[]>();

  constructor(
    private readonly clock: Clock,
    private readonly ttlMs: number,
  ) {}

  save(email: string, claim: SignUpClaim): void {
    const now = this.clock.now().getTime();
    this.purge(now);
    const list = this.claims.get(email) ?? [];
    list.push({ claim, expiresAt: now + this.ttlMs });
    this.claims.delete(email);
    this.claims.set(email, list);
    if (this.claims.size > MAX_ADDRESSES) this.claims.delete(this.claims.keys().next().value!);
  }

  take(email: string): SignUpClaim[] {
    const now = this.clock.now().getTime();
    const list = this.claims.get(email) ?? [];
    this.claims.delete(email);
    return list.filter((item) => item.expiresAt > now).map((item) => item.claim);
  }

  size(): number {
    return this.claims.size;
  }

  clear(): void {
    this.claims.clear();
  }

  private purge(now: number): void {
    for (const [email, list] of this.claims) {
      const alive = list.filter((item) => item.expiresAt > now);
      if (alive.length === 0) this.claims.delete(email);
      else this.claims.set(email, alive);
    }
  }
}
