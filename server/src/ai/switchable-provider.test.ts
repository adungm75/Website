import type { AiProviderName } from '@app/shared';
import { describe, expect, it, vi } from 'vitest';
import { AiUnavailableError, type AiProvider } from './ai-provider';
import { SwitchableAiProvider } from './switchable-provider';

const provider = (name: string, answer: string | Error): AiProvider => ({
  name,
  async *chat() {
    if (answer instanceof Error) throw answer;
    yield answer;
  },
  async generateJson() {
    if (answer instanceof Error) throw answer;
    return { from: answer };
  },
});

const collect = async (stream: AsyncIterable<string>) => {
  let text = '';
  for await (const piece of stream) text += piece;
  return text;
};

describe('SwitchableAiProvider', () => {
  it('asks at every call which provider is chosen, so a change needs no restart', async () => {
    let chosen: AiProviderName = 'mock';
    const switchable = new SwitchableAiProvider(
      new Map([
        ['mock', provider('mock', 'giả')],
        ['groq', provider('groq', 'thật')],
      ]),
      async () => chosen,
      undefined,
      { warn: vi.fn() },
    );
    expect(await switchable.generateJson([], { name: 'x', schema: {} })).toEqual({ from: 'giả' });
    chosen = 'groq';
    expect(await collect(switchable.chat([]))).toBe('thật');
  });

  it('keeps the fallback of the environment behind the chosen provider', async () => {
    const warn = vi.fn();
    const switchable = new SwitchableAiProvider(
      new Map([
        ['groq', provider('groq', new AiUnavailableError('groq', '429'))],
        ['openrouter', provider('openrouter', 'dự phòng')],
      ]),
      async () => 'groq',
      'openrouter',
      { warn },
    );
    expect(await collect(switchable.chat([]))).toBe('dự phòng');
    expect(warn).toHaveBeenCalledOnce();
  });
});
