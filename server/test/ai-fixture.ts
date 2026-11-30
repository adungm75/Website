import { expect } from 'vitest';
import type { AiProvider, ChatMessage, JsonSchemaSpec } from '../src/ai/ai-provider';
import { MockProvider } from '../src/ai/mock-provider';

/**
 * An AI provider that answers from a script, one entry per call: a value (for `generateJson`),
 * a list of pieces (for `chat`), a function run meanwhile that gives the answer, or an error
 * to throw. It remembers what it was sent; with an
 * empty script it answers like the mock.
 */
export class ScriptedProvider implements AiProvider {
  readonly sent: ChatMessage[][] = [];
  script: unknown[] = [];
  private readonly mock = new MockProvider();

  constructor(readonly name: string) {}

  async *chat(messages: ChatMessage[]): AsyncIterable<string> {
    this.sent.push(messages);
    const next = this.script.shift();
    if (next instanceof Error) throw next;
    if (Array.isArray(next)) {
      for (const piece of next) {
        if (piece instanceof Error) throw piece;
        yield String(piece);
      }
      return;
    }
    yield* this.mock.chat();
  }

  async generateJson(messages: ChatMessage[], schema: JsonSchemaSpec): Promise<unknown> {
    this.sent.push(messages);
    expect(schema.schema).toMatchObject({ type: 'object', additionalProperties: false });
    const next = this.script.shift();
    if (next instanceof Error) throw next;
    // A function runs while the "model" is writing, then gives the answer.
    if (typeof next === 'function') return (next as () => Promise<unknown>)();
    return next ?? this.mock.generateJson(messages, schema);
  }

  reset(): void {
    this.sent.length = 0;
    this.script = [];
  }
}

/** The events of a server-sent event stream, in order. */
export function parseEvents(text: string): { event: string; data: unknown }[] {
  return text
    .split('\n\n')
    .filter((block) => block.trim() !== '')
    .map((block) => {
      const event = /^event: (.*)$/m.exec(block)?.[1] ?? 'message';
      const data = /^data: (.*)$/m.exec(block)?.[1] ?? 'null';
      return { event, data: JSON.parse(data) as unknown };
    });
}
