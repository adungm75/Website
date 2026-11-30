/** One turn of a conversation with a language model. */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** A JSON schema the answer must follow, with the name the API asks for. */
export interface JsonSchemaSpec {
  name: string;
  schema: Record<string, unknown>;
}

/**
 * Adapter of a language model service (section 8.12). Every provider speaks the
 * `/v1/chat/completions` dialect of OpenAI; the mock answers without any network.
 */
export interface AiProvider {
  /** For logs and for the screen; never a key. */
  readonly name: string;
  /** The answer as it is written, piece by piece. */
  chat(messages: ChatMessage[], options?: { signal?: AbortSignal }): AsyncIterable<string>;
  /** One answer, parsed as JSON, asked to follow `schema`; not streamed (Groq cannot). */
  generateJson(messages: ChatMessage[], schema: JsonSchemaSpec): Promise<unknown>;
}

/**
 * The provider could not answer now: too many requests (429), a server error (5xx), no answer
 * in time or no connection. Another provider may be tried.
 */
export class AiUnavailableError extends Error {
  constructor(
    readonly provider: string,
    readonly reason: string,
  ) {
    super(`AI provider ${provider} unavailable: ${reason}`);
    this.name = 'AiUnavailableError';
  }
}

/**
 * The provider answered, but not with something usable: `invalid` when the answer itself was
 * wrong (not JSON, no content, a 400 for an answer that broke the schema), worth asking again;
 * `refused` when the service will not serve the request (401, 403, 404…), a matter of setup.
 */
export class AiRequestError extends Error {
  constructor(
    readonly provider: string,
    readonly reason: string,
    readonly kind: 'invalid' | 'refused',
  ) {
    super(`AI provider ${provider} refused the request: ${reason}`);
    this.name = 'AiRequestError';
  }
}
