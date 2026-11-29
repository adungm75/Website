import type { ViolationType } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { ViolationStateMachine, type ViolationState } from './violation-state-machine';

const machine = new ViolationStateMachine();
const ALL: ViolationType[] = ['01', '02', '03', '04', '05', '07', '08', '09', '10'];
const at = (seconds: number) => new Date(Date.UTC(2026, 11, 1, 1, 0, 0) + seconds * 1000);

/** Runs events one by one, keeping the state the way the service stores it. */
function run(
  events: [ViolationType, number][],
  counted = ALL,
  start: ViolationState = { count: 0, open: null },
) {
  let state = start;
  let id = 0;
  return events.map(([type, seconds]) => {
    const decision = machine.apply(state, { type, at: at(seconds) }, counted);
    const violationId = decision.mergeInto ?? `v${++id}`;
    state = {
      count: decision.count,
      open:
        decision.mergeInto && state.open
          ? { ...state.open, counted: decision.counted }
          : { id: violationId, occurredAt: at(seconds), counted: decision.counted },
    };
    return decision;
  });
}

describe('ViolationStateMachine (US-32, section 8.8)', () => {
  it('goes 1, 2, 3, 4 for four counted events more than 3 seconds apart; the 4th stops (criterion 1)', () => {
    const decisions = run([
      ['04', 0],
      ['05', 4],
      ['07', 8],
      ['10', 12],
    ]);
    expect(decisions.map((d) => d.level)).toEqual([1, 2, 3, 4]);
    expect(decisions.map((d) => d.count)).toEqual([1, 2, 3, 3]);
    expect(decisions.map((d) => d.stop)).toEqual([false, false, false, true]);
    expect(decisions.every((d) => d.newlyCounted && d.mergeInto === null)).toBe(true);
  });

  it('counts events within 3 seconds once, merging them into the first (criterion 2)', () => {
    const [first, second, third, fourth] = run([
      ['07', 0],
      ['04', 1],
      ['05', 3],
      ['04', 3.5],
    ]);
    expect(first).toMatchObject({ mergeInto: null, level: 1, count: 1, newlyCounted: true });
    for (const merged of [second, third]) {
      expect(merged).toMatchObject({ mergeInto: 'v1', count: 1, newlyCounted: false });
    }
    // The window runs from the first event, so it does not stretch forever.
    expect(fourth).toMatchObject({ mergeInto: null, level: 2, count: 2, newlyCounted: true });
  });

  it('records a type the session does not count, without counting it (criterion 3)', () => {
    const [decision] = run([['08', 0]], ['04', '05']);
    expect(decision).toMatchObject({
      mergeInto: null,
      counted: false,
      newlyCounted: false,
      level: null,
      count: 0,
      stop: false,
    });
  });

  it('counts a merged group once a counted type joins an uncounted first event', () => {
    const [first, second] = run(
      [
        ['07', 0],
        ['04', 1],
      ],
      ['04'],
    );
    expect(first).toMatchObject({ counted: false, count: 0 });
    expect(second).toMatchObject({
      mergeInto: 'v1',
      counted: true,
      newlyCounted: true,
      level: 1,
      count: 1,
    });
  });

  it('stops at once on the next counted event when the count is already 3 (a reopened attempt)', () => {
    const [decision] = run([['04', 0]], ALL, { count: 3, open: null });
    expect(decision).toMatchObject({ level: 4, count: 3, stop: true });
  });

  it('starts a new group after an old one, whatever its type', () => {
    const start = { count: 1, open: { id: 'old', occurredAt: at(-10), counted: true } };
    const [decision] = run([['05', 0]], ALL, start);
    expect(decision).toMatchObject({ mergeInto: null, level: 2, count: 2 });
  });
});
