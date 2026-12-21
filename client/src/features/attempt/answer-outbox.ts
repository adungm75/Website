import { examTab } from '@/lib/exam-tab';
import type { AttemptView, LearnerAnswer, SaveAnswersInput } from '@app/shared';

export interface LocalAnswer {
  response: LearnerAnswer;
  /** ISO, by the server's clock as the page knows it. */
  savedAt: string;
  flagged: boolean;
}

interface Stored {
  answers: Record<string, LocalAnswer>;
  /** Question ids not yet accepted by the server. */
  pending: string[];
}

/** Where a browser keeps what it has not been able to send yet (or has, as a backup). */
export interface AnswerStore {
  read(key: string): string | null;
  write(key: string, value: string): void;
  remove(key: string): void;
}

export const browserStore: AnswerStore = {
  read: (key) => {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write: (key, value) => {
    try {
      window.sessionStorage.setItem(key, value);
    } catch {
      // Storage full or blocked: the answer still goes to the server with the next send.
    }
  },
  remove: (key) => {
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Nothing to do.
    }
  },
};

/**
 * The answers of one attempt on this device (US-28): every change is written locally at once,
 * then sent in batches; whatever could not be sent stays pending, also across a reload.
 */
export class AnswerOutbox {
  private state: Stored;

  constructor(
    private readonly attemptId: string,
    private readonly store: AnswerStore = browserStore,
  ) {
    this.state = this.load();
  }

  /**
   * What the page shows on load: the server's answers, replaced by local ones that are newer
   * (given while offline, or not yet sent before a reload). Those stay pending.
   */
  merge(server: AttemptView['answers']): Map<string, LocalAnswer> {
    const result = new Map<string, LocalAnswer>(
      server.map((item) => [
        item.questionId,
        { response: item.response as LearnerAnswer, savedAt: item.savedAt, flagged: item.flagged },
      ]),
    );
    const pending = new Set(this.state.pending);
    for (const [questionId, local] of Object.entries(this.state.answers)) {
      const known = result.get(questionId);
      if (!known || local.savedAt > known.savedAt) {
        result.set(questionId, local);
        pending.add(questionId);
      }
    }
    this.state = { answers: Object.fromEntries(result), pending: [...pending] };
    this.save();
    return result;
  }

  record(questionId: string, answer: LocalAnswer): void {
    this.state.answers[questionId] = answer;
    if (!this.state.pending.includes(questionId)) this.state.pending.push(questionId);
    this.save();
  }

  get pendingCount(): number {
    return this.state.pending.length;
  }

  /** The batch to send now, or undefined when nothing is pending. */
  batch(): SaveAnswersInput | undefined {
    if (this.state.pending.length === 0) return undefined;
    return {
      answers: this.state.pending.map((questionId) => ({
        questionId,
        ...this.state.answers[questionId]!,
      })),
    };
  }

  /** The server took `sent`: those answers are no longer pending, unless changed meanwhile. */
  confirm(sent: SaveAnswersInput): void {
    const unchanged = new Set(
      sent.answers
        .filter((item) => this.state.answers[item.questionId]?.savedAt === item.savedAt)
        .map((item) => item.questionId),
    );
    this.state.pending = this.state.pending.filter((id) => !unchanged.has(id));
    this.save();
  }

  /** Answers the server will never take (a wrong shape): no longer sent. */
  drop(questionIds: string[]): void {
    const dropped = new Set(questionIds);
    this.state.pending = this.state.pending.filter((id) => !dropped.has(id));
    this.save();
  }

  /** The attempt is over: nothing of it stays on the device. */
  clear(): void {
    this.state = { answers: {}, pending: [] };
    this.store.remove(this.key);
  }

  private get key() {
    return `attempt:${examTab}:${this.attemptId}:answers`;
  }

  private load(): Stored {
    try {
      const parsed = JSON.parse(this.store.read(this.key) ?? '') as Stored;
      if (parsed && typeof parsed.answers === 'object' && Array.isArray(parsed.pending)) {
        return parsed;
      }
    } catch {
      // Nothing stored, or not readable: start empty.
    }
    return { answers: {}, pending: [] };
  }

  private save(): void {
    this.store.write(this.key, JSON.stringify(this.state));
  }
}
