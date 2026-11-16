import type { Role, SchoolType } from './constants';

/**
 * Sample accounts (section 6.3). `npm run seed` creates them, the development-only quick
 * sign-in page lists them, and the end-to-end tests sign in with them.
 * They exist for demos and tests: never seed a production database.
 */
export const DEMO_PASSWORD = 'Demo@1234';

export interface DemoAccount {
  email: string;
  name: string;
  role: Role;
  /** Learner code (`ma_so`). */
  code?: string;
  homeClass?: string;
  /** `YYYY-MM-DD` */
  birthDate?: string;
}

const LEARNER_NAMES = [
  'Nguyễn Văn An',
  'Trần Thị Bình',
  'Lê Hoàng Cường',
  'Phạm Thị Dung',
  'Hoàng Minh Đức',
  'Vũ Thị Giang',
  'Đặng Quốc Huy',
  'Bùi Thị Hương',
  'Đỗ Anh Khoa',
  'Ngô Thị Lan',
  'Dương Văn Minh',
  'Lý Thị Ngọc',
] as const;

const twoDigits = (n: number) => String(n).padStart(2, '0');

const ADMIN: DemoAccount = { email: 'admin@demo.local', name: 'Quản trị viên', role: 'quan_tri' };

export const DEMO_ACCOUNTS: Record<SchoolType, readonly DemoAccount[]> = {
  dai_hoc: [
    ADMIN,
    { email: 'giangvien@demo.local', name: 'Đào Minh Tuấn', role: 'nguoi_day' },
    ...LEARNER_NAMES.map((name, index): DemoAccount => ({
      email: `sv${twoDigits(index + 1)}@demo.local`,
      name,
      role: 'nguoi_hoc',
      code: String(2310001 + index),
      homeClass: '23KTMT2',
    })),
  ],
  pho_thong: [
    ADMIN,
    { email: 'giaovien@demo.local', name: 'Đào Minh Tuấn', role: 'nguoi_day' },
    // Born in 2011: under 16 during the 2026–2027 school year, so the parent-consent flow applies.
    ...LEARNER_NAMES.map((name, index): DemoAccount => ({
      email: `hs${twoDigits(index + 1)}@demo.local`,
      name,
      role: 'nguoi_hoc',
      code: `10A1-${twoDigits(index + 1)}`,
      homeClass: '10A1',
      birthDate: `2011-${twoDigits(index + 1)}-15`,
    })),
  ],
};
