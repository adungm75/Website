/**
 * Runs the tasks of one key (an attempt) one after the other, in this process. Events of one
 * attempt are counted under the attempt's row lock; without this queue a burst of events would
 * each hold a pooled connection while waiting for that lock, and could starve everyone else.
 * With it, an attempt has at most one transaction at a time. When too many wait, the newest is
 * dropped: a page sends a few events per behaviour, and they merge within 3 seconds anyway.
 */
export class AttemptQueue {
  private readonly tails = new Map<string, { tail: Promise<unknown>; waiting: number }>();

  constructor(private readonly maxWaiting = 10) {}

  /** @returns the task's result, or `dropped` when the queue of the key is full. */
  async run<T>(key: string, task: () => Promise<T>): Promise<T | typeof AttemptQueue.DROPPED> {
    const entry = this.tails.get(key) ?? { tail: Promise.resolve(), waiting: 0 };
    if (entry.waiting >= this.maxWaiting) return AttemptQueue.DROPPED;
    entry.waiting++;
    this.tails.set(key, entry);
    const result = entry.tail.then(task, task);
    entry.tail = result.catch(() => undefined);
    try {
      return await result;
    } finally {
      entry.waiting--;
      if (entry.waiting === 0 && this.tails.get(key) === entry) this.tails.delete(key);
    }
  }

  static readonly DROPPED = Symbol('dropped');
}
