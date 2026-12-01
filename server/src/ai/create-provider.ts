import type { Env } from '../common/env';
import type { Logger } from '../common/logger';
import type { AiProvider } from './ai-provider';
import { FallbackProvider } from './fallback-provider';
import { MockProvider } from './mock-provider';
import { GroqProvider, OllamaProvider, OpenRouterProvider } from './openai-compatible';

type AiEnv = Pick<
  Env,
  | 'AI_PROVIDER'
  | 'AI_FALLBACK_PROVIDER'
  | 'GROQ_API_KEY'
  | 'GROQ_MODEL'
  | 'OPENROUTER_API_KEY'
  | 'OPENROUTER_MODEL'
  | 'OLLAMA_BASE_URL'
  | 'OLLAMA_MODEL'
  | 'AI_TIMEOUT_MS'
>;

function build(name: AiEnv['AI_PROVIDER'], env: AiEnv, fetcher?: typeof fetch): AiProvider {
  const common = { timeoutMs: env.AI_TIMEOUT_MS, ...(fetcher && { fetch: fetcher }) };
  switch (name) {
    case 'groq':
      return new GroqProvider({
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey: env.GROQ_API_KEY,
        model: env.GROQ_MODEL,
        ...common,
      });
    case 'openrouter':
      return new OpenRouterProvider({
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: env.OPENROUTER_API_KEY,
        model: env.OPENROUTER_MODEL,
        ...common,
      });
    case 'ollama':
      return new OllamaProvider({
        baseUrl: `${env.OLLAMA_BASE_URL.replace(/\/+$/, '')}/v1`,
        model: env.OLLAMA_MODEL ?? '',
        ...common,
      });
    case 'mock':
      return new MockProvider();
  }
}

/** Every provider this server can call: Mock, and each real one whose key it has (US-51). */
export function availableProviders(
  env: AiEnv,
  fetcher?: typeof fetch,
): Map<AiEnv['AI_PROVIDER'], AiProvider> {
  const providers = new Map<AiEnv['AI_PROVIDER'], AiProvider>([['mock', build('mock', env)]]);
  if (env.GROQ_API_KEY) providers.set('groq', build('groq', env, fetcher));
  if (env.OPENROUTER_API_KEY) providers.set('openrouter', build('openrouter', env, fetcher));
  if (env.OLLAMA_MODEL) providers.set('ollama', build('ollama', env, fetcher));
  return providers;
}

/** The provider chosen by `AI_PROVIDER`, behind `AI_FALLBACK_PROVIDER` when one is set. */
export function createAiProvider(
  env: AiEnv,
  logger: Pick<Logger, 'warn'>,
  fetcher?: typeof fetch,
): AiProvider {
  const main = build(env.AI_PROVIDER, env, fetcher);
  const fallback = env.AI_FALLBACK_PROVIDER;
  if (!fallback || fallback === env.AI_PROVIDER) return main;
  return new FallbackProvider(main, build(fallback, env, fetcher), logger);
}
