import {
  AiRequestError,
  AiUnavailableError,
  type AiProvider,
  type ChatMessage,
  type JsonSchemaSpec,
} from './ai-provider';

/** Aborts once nothing has come for `ms`; `touch()` starts the wait again. */
class IdleTimer {
  private readonly controller = new AbortController();
  private handle: ReturnType<typeof setTimeout>;

  constructor(private readonly ms: number) {
    this.handle = setTimeout(() => this.controller.abort(), ms);
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get expired(): boolean {
    return this.controller.signal.aborted;
  }

  touch(): void {
    clearTimeout(this.handle);
    this.handle = setTimeout(() => this.controller.abort(), this.ms);
  }

  stop(): void {
    clearTimeout(this.handle);
  }
}

export interface ProviderOptions {
  /** Up to `/v1`, without a trailing slash. */
  baseUrl: string;
  apiKey?: string;
  model: string;
  timeoutMs: number;
  /** Injected so tests never reach the network. */
  fetch?: typeof fetch;
}

/**
 * The `/v1/chat/completions` API shared by Groq, OpenRouter and Ollama. Subclasses only say who
 * they are and what their service needs on top. The key is sent in the Authorization header
 * and nowhere else: it never appears in an error, a log or a response.
 */
export abstract class OpenAiCompatibleProvider implements AiProvider {
  abstract readonly name: string;
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: ProviderOptions) {
    this.fetcher = options.fetch ?? fetch;
  }

  /** Fields a service needs in every request besides the common ones. */
  protected extraBody(): Record<string, unknown> {
    return {};
  }

  async *chat(
    messages: ChatMessage[],
    options: { signal?: AbortSignal } = {},
  ): AsyncIterable<string> {
    // A long answer may take minutes; what is given up is a provider that stops writing.
    const timer = new IdleTimer(this.options.timeoutMs);
    try {
      const response = await this.post({ messages, stream: true }, timer, options.signal);
      if (!response.body) throw new AiRequestError(this.name, 'empty stream', 'invalid');
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = '';
      for (;;) {
        let chunk: Awaited<ReturnType<typeof reader.read>>;
        try {
          chunk = await reader.read();
        } catch {
          throw new AiUnavailableError(this.name, timer.expired ? 'timeout' : 'stream interrupted');
        }
        if (chunk.done) return;
        timer.touch();
        pending += chunk.value;
        // Server-sent events: one `data: {...}` per line, ended by `data: [DONE]`.
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines) {
          const data = line.trim().startsWith('data:') ? line.trim().slice(5).trim() : null;
          if (data === null || data === '') continue;
          if (data === '[DONE]') return;
          const piece = this.deltaOf(data);
          if (piece) yield piece;
        }
      }
    } finally {
      timer.stop();
    }
  }

  async generateJson(messages: ChatMessage[], schema: JsonSchemaSpec): Promise<unknown> {
    const timer = new IdleTimer(this.options.timeoutMs);
    let content: unknown;
    try {
      const response = await this.post(
        {
          messages,
          stream: false,
          response_format: {
            type: 'json_schema',
            json_schema: { name: schema.name, strict: true, schema: schema.schema },
          },
        },
        timer,
      );
      try {
        const body = (await response.json()) as {
          choices?: { message?: { content?: unknown } }[];
        };
        content = body.choices?.[0]?.message?.content;
      } catch {
        // Headers came in time, but the body did not: as unavailable as no answer at all.
        if (timer.expired) throw new AiUnavailableError(this.name, 'timeout');
        throw new AiRequestError(this.name, 'answer is not JSON', 'invalid');
      }
    } finally {
      timer.stop();
    }
    if (typeof content !== 'string') {
      throw new AiRequestError(this.name, 'answer has no content', 'invalid');
    }
    try {
      return JSON.parse(content) as unknown;
    } catch {
      throw new AiRequestError(this.name, 'content is not JSON', 'invalid');
    }
  }

  private async post(
    body: Record<string, unknown>,
    timer: IdleTimer,
    signal?: AbortSignal,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(`${this.options.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.options.apiKey && { Authorization: `Bearer ${this.options.apiKey}` }),
        },
        body: JSON.stringify({ model: this.options.model, ...body, ...this.extraBody() }),
        signal: signal ? AbortSignal.any([signal, timer.signal]) : timer.signal,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new AiUnavailableError(this.name, timer.expired ? 'timeout' : 'no connection');
    }
    timer.touch();
    if (response.status === 429 || response.status >= 500) {
      throw new AiUnavailableError(this.name, `HTTP ${response.status}`);
    }
    // 400 is how Groq says the model's answer broke the schema: worth asking again.
    if (response.status === 400) throw new AiRequestError(this.name, 'HTTP 400', 'invalid');
    if (!response.ok) {
      throw new AiRequestError(this.name, `HTTP ${response.status}`, 'refused');
    }
    return response;
  }

  private deltaOf(data: string): string | undefined {
    try {
      const event = JSON.parse(data) as { choices?: { delta?: { content?: unknown } }[] };
      const content = event.choices?.[0]?.delta?.content;
      return typeof content === 'string' ? content : undefined;
    } catch {
      return undefined;
    }
  }
}

/** Groq: fast, but no streaming together with a JSON schema (section 8.12). */
export class GroqProvider extends OpenAiCompatibleProvider {
  readonly name = 'groq';
}

/** OpenRouter: only a route that honours every parameter, the JSON schema included. */
export class OpenRouterProvider extends OpenAiCompatibleProvider {
  readonly name = 'openrouter';
  protected override extraBody(): Record<string, unknown> {
    return { provider: { require_parameters: true } };
  }
}

/** Ollama on the school's own machine: no key, nothing leaves the school. */
export class OllamaProvider extends OpenAiCompatibleProvider {
  readonly name = 'ollama';
}
