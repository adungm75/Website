import type { PrismaClient } from '../common/prisma';
import type { SchoolConfig } from '../generated/prisma/client';

export interface AcademicRepository {
  /** The single CAU_HINH_TRUONG row, or null before the first seed. */
  findSchoolConfig(): Promise<SchoolConfig | null>;
}

export function createAcademicRepository(prisma: PrismaClient): AcademicRepository {
  return {
    findSchoolConfig() {
      return prisma.schoolConfig.findUnique({ where: { id: 'default' } });
    },
  };
}
