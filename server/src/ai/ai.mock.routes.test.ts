import type { GeneratedDraft } from '@app/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestContext } from '../../test/context';
import { signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';

// No AI setting at all: the assistant runs on the mock (US-46, criterion 1).
const ctx = createTestContext();
const app = createApp(ctx.container);

let teacher: Browser;
let subjectId: string;

beforeEach(async () => {
  await ctx.reset();
  teacher = await signUpVerified(app, ctx, { email: 'tuan@example.com', name: 'Đào Minh Tuấn' });
  await ctx.prisma.user.update({
    where: { email: 'tuan@example.com' },
    data: { role: 'nguoi_day' },
  });
  subjectId = (await ctx.prisma.subject.create({ data: { code: 'CNPM', name: 'CNPM' } })).id;
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => ctx.close());

describe('US-46 · the AI assistant without any provider configured', () => {
  it('answers with the fixed example set, valid by every rule, without the network', async () => {
    const network = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', network);
    const res = (
      await teacher
        .post('/api/ai/generate')
        .send({ subjectId, topic: 'nối cặp thuật ngữ', count: 2, kinds: ['noi_cap'] })
        .expect(201)
    ).body as GeneratedDraft;
    expect(res.usage).toMatchObject({ used: 1, limit: 50, provider: 'mock' });
    expect(res.draft.errors).toEqual([]);
    expect(res.draft.questions.map((q) => q.draft.type)).toEqual(['noi_cap', 'noi_cap']);
    expect(network).not.toHaveBeenCalled();
  });
});
