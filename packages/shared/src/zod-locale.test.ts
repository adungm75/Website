import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { schoolTypeSchema } from './index';

describe('Zod locale', () => {
  it('reports built-in validation errors in Vietnamese once the shared package is loaded', () => {
    const tooShort = z.string().min(1).safeParse('');
    expect(tooShort.error?.issues[0]?.message).toMatch(/^Quá nhỏ/);

    const wrongOption = schoolTypeSchema.safeParse('mam_non');
    expect(wrongOption.error?.issues[0]?.message).toMatch(/^Tùy chọn không hợp lệ/);
  });
});
