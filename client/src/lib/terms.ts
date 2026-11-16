import type { Role, SchoolType } from '@app/shared';

/**
 * Wording that depends on the kind of school (section 4 of the specification).
 * Pages take their labels from here and never hard-code "sinh viên" or "giảng viên".
 */
export interface Terms {
  /** Sinh viên / Học sinh */
  learner: string;
  /** Giảng viên / Giáo viên */
  teacher: string;
  /** The class an exam is assigned to. */
  class: string;
  classExample: string;
  /** The administrative class a learner belongs to; an attribute only. */
  homeClass: string;
  homeClassExample: string;
  learnerCode: string;
  termNames: readonly string[];
}

const TERMS: Record<SchoolType, Terms> = {
  dai_hoc: {
    learner: 'Sinh viên',
    teacher: 'Giảng viên',
    class: 'Lớp học phần',
    classExample: 'Công nghệ phần mềm, nhóm 01',
    homeClass: 'Lớp sinh hoạt',
    homeClassExample: '23KTMT2',
    learnerCode: 'Mã sinh viên',
    termNames: ['Học kì 1', 'Học kì 2', 'Học kì hè'],
  },
  pho_thong: {
    learner: 'Học sinh',
    teacher: 'Giáo viên',
    class: 'Lớp môn học',
    classExample: 'Toán – 10A1',
    homeClass: 'Lớp chủ nhiệm',
    homeClassExample: '10A1',
    learnerCode: 'Mã học sinh',
    termNames: ['Học kì 1', 'Học kì 2'],
  },
};

export function getTerms(schoolType: SchoolType): Terms {
  return TERMS[schoolType];
}

/** What a role is called at this kind of school. */
export function roleLabel(role: Role, terms: Terms): string {
  if (role === 'quan_tri') return 'Quản trị viên';
  return role === 'nguoi_day' ? terms.teacher : terms.learner;
}

/** A term in the middle of a sentence: "giảng viên có thể gỡ vi phạm này". */
export function lower(term: string): string {
  return term.toLocaleLowerCase('vi');
}
