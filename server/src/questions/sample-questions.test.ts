import { QuestionValidator } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { SAMPLE_QUESTIONS } from '../../prisma/seed-questions';

describe('sample question bank (section 6.3)', () => {
  it('has about forty questions of the four kinds, every one valid', () => {
    expect(SAMPLE_QUESTIONS).toHaveLength(40);
    expect(new Set(SAMPLE_QUESTIONS.map((q) => q.type))).toEqual(
      new Set(['mot_dap_an', 'nhieu_dap_an', 'keo_tha', 'noi_cap']),
    );
    const { errors } = new QuestionValidator().validate(SAMPLE_QUESTIONS);
    expect(errors).toEqual([]);
  });
});
