import type { AiProviderName } from '@app/shared';
import type { Logger } from '../common/logger';
import type { AiProvider, ChatMessage, JsonSchemaSpec } from './ai-provider';
import { FallbackProvider } from './fallback-provider';

/**
 * The provider an administrator chose on Q3 (US-51), behind the fallback of the environment.
 * Every provider whose key the server has is built once at start-up; each call asks which one
 * is chosen now, so a change takes effect at the next request without a restart.
 */
export class SwitchableAiProvider implements AiProvider {
  /**
   * Requests run at the same time may use different providers, so this names none of them;
   * the errors of a call carry the name of the provider that failed.
   */
  readonly name = 'switchable';

  constructor(
    private readonly providers: ReadonlyMap<AiProviderName, AiProvider>,
    private readonly chosen: () => Promise<AiProviderName>,
    private readonly fallback: AiProviderName | undefined,
    private readonly logger: Pick<Logger, 'warn'>,
  ) {}

  async *chat(messages: ChatMessage[], options?: { signal?: AbortSignal }): AsyncIterable<string> {
    yield* (await this.pick()).chat(messages, options);
  }

  async generateJson(messages: ChatMessage[], schema: JsonSchemaSpec): Promise<unknown> {
    return (await this.pick()).generateJson(messages, schema);
  }

  private async pick(): Promise<AiProvider> {
    const name = await this.chosen();
    const main = this.providers.get(name);
    if (!main) throw new Error(`AI provider ${name} has no key on this server`);
    const fallback = this.fallback && this.fallback !== name && this.providers.get(this.fallback);
    return fallback ? new FallbackProvider(main, fallback, this.logger) : main;
  }
}
