import { describe, expect, it } from 'vitest';
import { AnswerOutbox, type AnswerStore } from './answer-outbox';

class MemoryStore implements AnswerStore {
  readonly data = new Map<string, string>();
  read(key: string) {
    return this.data.get(key) ?? null;
  }
  write(key: string, value: string) {
    this.data.set(key, value);
  }
  remove(key: string) {
    this.data.delete(key);
  }
}

const t = (seconds: number) => new Date(Date.UTC(2026, 11, 1, 1, 0, seconds)).toISOString();

describe('answer outbox (US-28)', () => {
  it('keeps every answer on the device at once (criterion 1)', () => {
    const store = new MemoryStore();
    new AnswerOutbox('bai1', store).record('q1', {
      response: { choice: 'b' },
      savedAt: t(1),
      flagged: false,
    });
    // A new page (a reload) finds it again, still to be sent.
    const again = new AnswerOutbox('bai1', store);
    expect(again.pendingCount).toBe(1);
    expect(again.batch()).toEqual({
      answers: [{ questionId: 'q1', response: { choice: 'b' }, savedAt: t(1), flagged: false }],
    });
  });

  it('sends only what is pending, and keeps an answer changed while it was being sent', () => {
    const outbox = new AnswerOutbox('bai1', new MemoryStore());
    outbox.record('q1', { response: { choice: 'a' }, savedAt: t(1), flagged: false });
    outbox.record('q2', { response: { choices: ['a'] }, savedAt: t(1), flagged: true });
    const sent = outbox.batch()!;
    outbox.record('q2', { response: { choices: ['a', 'b'] }, savedAt: t(2), flagged: true });
    outbox.confirm(sent);
    expect(outbox.batch()?.answers.map((item) => item.questionId)).toEqual(['q2']);
    outbox.confirm(outbox.batch()!);
    expect(outbox.batch()).toBeUndefined();
  });

  it('prefers the newer of the server’s and the device’s answers on load (criterion 3)', () => {
    const store = new MemoryStore();
    const before = new AnswerOutbox('bai1', store);
    before.record('q1', { response: { choice: 'c' }, savedAt: t(30), flagged: false });
    before.record('q2', { response: { choice: 'a' }, savedAt: t(5), flagged: false });
    before.confirm(before.batch()!);

    const merged = new AnswerOutbox('bai1', store).merge([
      { questionId: 'q1', response: { choice: 'a' }, savedAt: t(10), flagged: false },
      { questionId: 'q2', response: { choice: 'b' }, savedAt: t(20), flagged: false },
      { questionId: 'q3', response: { choice: 'd' }, savedAt: t(1), flagged: true },
    ]);
    expect(merged.get('q1')?.response).toEqual({ choice: 'c' });
    expect(merged.get('q2')?.response).toEqual({ choice: 'b' });
    expect(merged.get('q3')).toMatchObject({ response: { choice: 'd' }, flagged: true });
    // The local one, newer, is sent again.
    expect(new AnswerOutbox('bai1', store).batch()?.answers.map((item) => item.questionId)).toEqual(
      ['q1'],
    );
  });

  it('drops what the server refuses, and forgets everything once the attempt is over', () => {
    const store = new MemoryStore();
    const outbox = new AnswerOutbox('bai1', store);
    outbox.record('q1', { response: { choice: 'a' }, savedAt: t(1), flagged: false });
    outbox.record('q2', { response: { choice: 'b' }, savedAt: t(1), flagged: false });
    outbox.drop(['q1']);
    expect(outbox.batch()?.answers.map((item) => item.questionId)).toEqual(['q2']);
    outbox.clear();
    expect(store.data.has('attempt:bai1:answers')).toBe(false);
    expect(outbox.batch()).toBeUndefined();
  });

  it('starts empty when what is stored cannot be read', () => {
    const store = new MemoryStore();
    store.write('attempt:bai1:answers', '{not json');
    expect(new AnswerOutbox('bai1', store).batch()).toBeUndefined();
  });

  it('keeps attempts apart', () => {
    const store = new MemoryStore();
    new AnswerOutbox('bai1', store).record('q1', {
      response: { choice: 'a' },
      savedAt: t(1),
      flagged: false,
    });
    expect(new AnswerOutbox('bai2', store).batch()).toBeUndefined();
  });
});
