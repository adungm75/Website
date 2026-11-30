import { aiQuestionSetSchema } from '@app/shared';
import { describe, expect, it, vi } from 'vitest';
import { AiRequestError, AiUnavailableError, type AiProvider } from './ai-provider';
import { createAiProvider } from './create-provider';
import { FallbackProvider } from './fallback-provider';
import { MockProvider } from './mock-provider';
import { GroqProvider, OpenRouterProvider } from './openai-compatible';

const KEY = 'gsk_secret_key_123';
const logger = { warn: vi.fn() };
const SCHEMA = { name: 'question_set', schema: { type: 'object' } };
const MESSAGES = [
  { role: 'system' as const, content: 'Bạn là trợ lý.' },
  { role: 'user' as const, content: 'Soạn 2 câu về kiểm thử.' },
];

const answer = (content: string) =>
  Response.json({ choices: [{ message: { role: 'assistant', content } }] });

/** A server-sent event stream, one chunk per string. */
function stream(chunks: string[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
}

async function collect(iterable: AsyncIterable<string>): Promise<string> {
  let text = '';
  for await (const piece of iterable) text += piece;
  return text;
}

const groq = (fetcher: typeof fetch, timeoutMs = 5000) =>
  new GroqProvider({
    baseUrl: 'https://api.groq.com/openai/v1',
    apiKey: KEY,
    model: 'openai/gpt-oss-120b',
    timeoutMs,
    fetch: fetcher,
  });

describe('OpenAI-compatible providers', () => {
  it('asks for a strict JSON schema, without streaming, and parses the answer', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => answer('{"questions":[]}'));
    const result = await groq(fetcher).generateJson(MESSAGES, SCHEMA);
    expect(result).toEqual({ questions: [] });

    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(init?.body))).toEqual({
      model: 'openai/gpt-oss-120b',
      messages: MESSAGES,
      stream: false,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'question_set', strict: true, schema: { type: 'object' } },
      },
    });
  });

  it('asks OpenRouter for a route that honours every parameter', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => answer('{}'));
    await new OpenRouterProvider({
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: KEY,
      model: 'openai/gpt-oss-20b',
      timeoutMs: 5000,
      fetch: fetcher,
    }).generateJson(MESSAGES, SCHEMA);
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toMatchObject({
      provider: { require_parameters: true },
    });
  });

  it('streams a conversation piece by piece, across chunk borders', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      stream([
        'data: {"choices":[{"delta":{"content":"Xin "}}]}\n\ndata: {"choi',
        'ces":[{"delta":{"content":"chào"}}]}\n\n: keep-alive\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    const pieces: string[] = [];
    for await (const piece of groq(fetcher).chat(MESSAGES)) pieces.push(piece);
    expect(pieces).toEqual(['Xin ', 'chào']);
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toMatchObject({ stream: true });
  });

  it('calls 429, 5xx, a timeout and no connection "unavailable"; other refusals are not', async () => {
    for (const status of [429, 500, 503]) {
      const provider = groq(async () => new Response('busy', { status }));
      await expect(provider.generateJson(MESSAGES, SCHEMA)).rejects.toBeInstanceOf(
        AiUnavailableError,
      );
    }
    await expect(
      groq(async () => Promise.reject(new TypeError('fetch failed'))).generateJson(
        MESSAGES,
        SCHEMA,
      ),
    ).rejects.toBeInstanceOf(AiUnavailableError);
    const silent = groq(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
      30,
    );
    await expect(silent.generateJson(MESSAGES, SCHEMA)).rejects.toMatchObject({
      reason: 'timeout',
    });
    await expect(
      groq(async () => new Response('bad', { status: 400 })).generateJson(MESSAGES, SCHEMA),
    ).rejects.toBeInstanceOf(AiRequestError);
    await expect(
      groq(async () => answer('not json')).generateJson(MESSAGES, SCHEMA),
    ).rejects.toBeInstanceOf(AiRequestError);
  });

  it('never puts the key in an error', async () => {
    const errors: unknown[] = [];
    for (const status of [401, 429]) {
      await groq(async () => new Response('x', { status }))
        .generateJson(MESSAGES, SCHEMA)
        .catch((error: unknown) => errors.push(error));
    }
    for (const error of errors) {
      expect(String(error)).not.toContain(KEY);
      expect(JSON.stringify(error)).not.toContain(KEY);
    }
  });
});

describe('FallbackProvider', () => {
  const failing = (error: Error): AiProvider => ({
    name: 'groq',
    // eslint-disable-next-line require-yield
    async *chat() {
      throw error;
    },
    generateJson: () => Promise.reject(error),
  });

  it('moves to the fallback when the main provider is unavailable', async () => {
    const provider = new FallbackProvider(
      failing(new AiUnavailableError('groq', 'HTTP 429')),
      new MockProvider(),
      logger,
    );
    expect(
      aiQuestionSetSchema.parse(await provider.generateJson(MESSAGES, SCHEMA)).questions,
    ).toHaveLength(2);
    expect(await collect(provider.chat(MESSAGES))).toContain('câu trả lời mẫu');
    expect(logger.warn).toHaveBeenCalled();
  });

  it('does not try elsewhere a request the main provider refused', async () => {
    const provider = new FallbackProvider(
      failing(new AiRequestError('groq', 'HTTP 401', 'refused')),
      new MockProvider(),
      logger,
    );
    await expect(provider.generateJson(MESSAGES, SCHEMA)).rejects.toBeInstanceOf(AiRequestError);
  });
});

describe('MockProvider and the factory', () => {
  it('answers a valid set of the size asked for, without any network', async () => {
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetcher);
    const set = aiQuestionSetSchema.parse(
      await new MockProvider().generateJson([{ role: 'user', content: 'Soạn 7 câu về UML' }]),
    );
    expect(set.questions).toHaveLength(7);
    expect(new Set(set.questions.map((q) => q.stem)).size).toBe(7);
    expect(fetcher).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('builds the provider of the environment, with its fallback', () => {
    const env = {
      AI_PROVIDER: 'groq' as const,
      AI_FALLBACK_PROVIDER: 'openrouter' as const,
      GROQ_API_KEY: KEY,
      GROQ_MODEL: 'openai/gpt-oss-120b',
      OPENROUTER_API_KEY: 'or-key',
      OPENROUTER_MODEL: 'openai/gpt-oss-20b',
      OLLAMA_BASE_URL: 'http://localhost:11434',
      OLLAMA_MODEL: undefined,
      AI_TIMEOUT_MS: 60_000,
    };
    expect(createAiProvider(env, logger)).toBeInstanceOf(FallbackProvider);
    expect(createAiProvider({ ...env, AI_FALLBACK_PROVIDER: undefined }, logger)).toBeInstanceOf(
      GroqProvider,
    );
    expect(
      createAiProvider({ ...env, AI_PROVIDER: 'mock', AI_FALLBACK_PROVIDER: undefined }, logger)
        .name,
    ).toBe('mock');
  });
});
