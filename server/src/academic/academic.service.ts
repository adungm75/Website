import { DEFAULT_SYSTEM_NAME, DEFAULT_TIMEZONE, type SchoolType } from '@app/shared';
import type { AcademicRepository } from './academic.repository';

export interface SchoolSettings {
  /** Null until an administrator (or the seed) has named the school. */
  schoolName: string | null;
  schoolType: SchoolType;
  systemName: string;
  timezone: string;
}

/** School configuration and, from increment 2 on, years, terms, subjects and classes. */
export interface AcademicService {
  /** Always answers: a database that was never seeded behaves like a university. */
  getSchoolSettings(): Promise<SchoolSettings>;
}

export function createAcademicService(deps: { repository: AcademicRepository }): AcademicService {
  return {
    async getSchoolSettings() {
      const config = await deps.repository.findSchoolConfig();
      return {
        schoolName: config?.schoolName ?? null,
        schoolType: config?.schoolType ?? 'dai_hoc',
        systemName: config?.systemName ?? DEFAULT_SYSTEM_NAME,
        timezone: config?.timezone ?? DEFAULT_TIMEZONE,
      };
    },
  };
}
