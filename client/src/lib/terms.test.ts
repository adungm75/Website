import { describe, expect, it } from 'vitest';
import { getTerms, lower } from './terms';

describe('getTerms', () => {
  it('uses university wording for dai_hoc', () => {
    expect(getTerms('dai_hoc')).toMatchObject({
      learner: 'Sinh viên',
      teacher: 'Giảng viên',
      class: 'Lớp học phần',
      homeClass: 'Lớp sinh hoạt',
      learnerCode: 'Mã sinh viên',
      termNames: ['Học kì 1', 'Học kì 2', 'Học kì hè'],
    });
  });

  it('uses high-school wording for pho_thong', () => {
    expect(getTerms('pho_thong')).toMatchObject({
      learner: 'Học sinh',
      teacher: 'Giáo viên',
      homeClass: 'Lớp chủ nhiệm',
      learnerCode: 'Mã học sinh',
      termNames: ['Học kì 1', 'Học kì 2'],
    });
  });

  it('gives an example of a class and of a home class for form hints', () => {
    expect(getTerms('dai_hoc').homeClassExample).toBe('23KTMT2');
    expect(getTerms('pho_thong').classExample).toBe('Toán – 10A1');
    expect(getTerms('pho_thong').homeClassExample).toBe('10A1');
  });
});

describe('lower', () => {
  it('lower-cases a term for use inside a sentence, keeping Vietnamese diacritics', () => {
    expect(lower(getTerms('dai_hoc').teacher)).toBe('giảng viên');
    expect(lower(getTerms('pho_thong').learner)).toBe('học sinh');
  });
});
