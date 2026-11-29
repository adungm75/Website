import type { ViolationType } from '@app/shared';

/** Section 8.7: `cua_so_gop_giay`. */
export const MERGE_WINDOW_MS = 3_000;
/** The 4th counted violation stops the attempt; the stored count never goes past 3. */
export const STOP_LEVEL = 4;
export const MAX_COUNT = 3;

/** What the server knows of an attempt before an event (US-32). */
export interface ViolationState {
  /** `so_vi_pham`, 0..3. */
  count: number;
  /** The latest violation of the attempt, which a new event may merge into. */
  open: { id: string; occurredAt: Date; counted: boolean } | null;
}

export interface ViolationDecision {
  /** The violation the event joins (its raw events grow), or null for a new one. */
  mergeInto: string | null;
  /** Whether the violation (new, or the one merged into) counts after this event. */
  counted: boolean;
  /** Whether this event made a violation count: the learner and the teacher hear of it. */
  newlyCounted: boolean;
  /** 1..4 for a violation that has just started to count; null otherwise. */
  level: number | null;
  /** `so_vi_pham` after the event. */
  count: number;
  /** The attempt is stopped and what was saved is submitted (`dung_bai`). */
  stop: boolean;
}

/**
 * The four-step violation state machine (section 8.8). Pure: it only decides. Events of one
 * attempt within 3 seconds of the first of a group are one violation, counted once (a switched
 * tab fires both `blur` and `visibilitychange`); the window runs from the first event so that
 * a stream of events cannot stretch one group forever. A group counts as soon as one of its
 * events is of a type the session counts.
 */
export class ViolationStateMachine {
  constructor(private readonly windowMs = MERGE_WINDOW_MS) {}

  apply(
    state: ViolationState,
    event: { type: ViolationType; at: Date },
    countedTypes: readonly ViolationType[],
  ): ViolationDecision {
    const countable = countedTypes.includes(event.type);
    const open =
      state.open && event.at.getTime() - state.open.occurredAt.getTime() <= this.windowMs
        ? state.open
        : null;

    if (open && (open.counted || !countable)) return this.unchanged(state, open.id, open.counted);
    if (!countable) return this.unchanged(state, null, false);

    const level = state.count + 1;
    return {
      mergeInto: open?.id ?? null,
      counted: true,
      newlyCounted: true,
      level,
      count: Math.min(level, MAX_COUNT),
      stop: level >= STOP_LEVEL,
    };
  }

  private unchanged(
    state: ViolationState,
    mergeInto: string | null,
    counted: boolean,
  ): ViolationDecision {
    return {
      mergeInto,
      counted,
      newlyCounted: false,
      level: null,
      count: state.count,
      stop: false,
    };
  }
}
