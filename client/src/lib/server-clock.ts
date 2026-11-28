import { useEffect, useState } from 'react';

/** When a page got the server's time: the time itself and the monotonic clock at that moment. */
export interface ServerAnchor {
  serverTime: string;
  /** `performance.now()` when the answer arrived. */
  receivedAt: number;
}

/** Marks data fetched from the server with the moment it arrived. */
export function anchored<T extends { serverTime: string }>(data: T): T & ServerAnchor {
  return { ...data, receivedAt: performance.now() };
}

/** The server's time now, from an anchor: it never follows the device's wall clock. */
export function serverNowOf(anchor: ServerAnchor): number {
  return new Date(anchor.serverTime).getTime() + (performance.now() - anchor.receivedAt);
}

/**
 * The server's time, ticking every second. It counts from when the server's time arrived on
 * the monotonic clock, so changing the device's clock, even in the middle of an exam, changes
 * nothing (US-27 criterion 5).
 */
export function useServerNow(anchor: ServerAnchor): number {
  const [now, setNow] = useState(() => serverNowOf(anchor));
  const [seen, setSeen] = useState(anchor);
  // A new anchor (fresh data): start from it at once, not a second later.
  if (seen !== anchor) {
    setSeen(anchor);
    setNow(serverNowOf(anchor));
  }
  useEffect(() => {
    const timer = window.setInterval(() => setNow(serverNowOf(anchor)), 1000);
    return () => window.clearInterval(timer);
  }, [anchor]);
  return now;
}
