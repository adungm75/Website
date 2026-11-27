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

/**
 * Claims live in memory, like the failed-attempt counters: the system runs as one server
 * process (section 8.5). A restart drops them, which only means the next confirmed code keeps
 * no password: the person is signed in by the code and sets one again.
 */
/** Addresses kept at most; past it the oldest goes, so a flood of sign-ups cannot fill memory. */
const MAX_ADDRESSES = 10_000;

export function createSignUpClaims(options: { clock: Clock; ttlMs: number }): SignUpClaims {
  // A Map keeps insertion order, so its first key is the address waiting longest.
  const claims = new Map<string, { claim: SignUpClaim; expiresAt: number }[]>();

  function purge(now: number) {
    for (const [email, list] of claims) {
      const alive = list.filter((item) => item.expiresAt > now);
      if (alive.length === 0) claims.delete(email);
      else claims.set(email, alive);
    }
  }

  return {
    save(email, claim) {
      const now = options.clock.now().getTime();
      purge(now);
      const list = claims.get(email) ?? [];
      list.push({ claim, expiresAt: now + options.ttlMs });
      claims.delete(email);
      claims.set(email, list);
      if (claims.size > MAX_ADDRESSES) claims.delete(claims.keys().next().value!);
    },
    take(email) {
      const now = options.clock.now().getTime();
      const list = claims.get(email) ?? [];
      claims.delete(email);
      return list.filter((item) => item.expiresAt > now).map((item) => item.claim);
    },
    size: () => claims.size,
    clear: () => claims.clear(),
  };
}
