import type { SheetKind } from '@app/shared';

/** What the "Soạn bộ đề" form asks for. */
export interface Request {
  subjectId: string;
  topic: string;
  count: number;
  kinds: SheetKind[];
  difficulty: '' | 'de' | 'trung_binh' | 'kho';
  material: string;
}

export const EMPTY_REQUEST: Request = {
  subjectId: '',
  topic: '',
  count: 10,
  kinds: ['mot_dap_an'],
  difficulty: '',
  material: '',
};
