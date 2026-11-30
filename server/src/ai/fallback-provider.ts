import type { Logger } from '../common/logger';
import {
  AiUnavailableError,
  type AiProvider,
  type ChatMessage,
  type JsonSchemaSpec,
} from './ai-provider';

/**
 * The main provider, and the fallback when the main one is unavailable: 429, 5xx, no answer in
 * time (section 8.12). A refusal of the request itself is not retried elsewhere. A conversation
 * moves to the fallback only before its first piece of text: the teacher never sees two answers
 * mixed.
 */
export class FallbackProvider implements AiProvider {
  constructor(
    private readonly main: AiProvider,
    private readonly fallback: AiProvider,
    private readonly logger: Pick<Logger, 'warn'>,
  ) {}

  get name(): string {
    return this.main.name;
  }

  async *chat(messages: ChatMessage[], options?: { signal?: AbortSignal }): AsyncIterable<string> {
    let started = false;
    try {
      for await (const piece of this.main.chat(messages, options)) {
        started = true;
        yield piece;
      }
      return;
    } catch (error) {
      if (started || !(error instanceof AiUnavailableError)) throw error;
      this.warn(error);
    }
    yield* this.fallback.chat(messages, options);
  }

  async generateJson(messages: ChatMessage[], schema: JsonSchemaSpec): Promise<unknown> {
    try {
      return await this.main.generateJson(messages, schema);
    } catch (error) {
      if (!(error instanceof AiUnavailableError)) throw error;
      this.warn(error);
      return this.fallback.generateJson(messages, schema);
    }
  }

  private warn(error: AiUnavailableError): void {
    this.logger.warn(
      { provider: error.provider, reason: error.reason, fallback: this.fallback.name },
      'AI provider unavailable, trying the fallback',
    );
  }
}
