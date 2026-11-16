import { DEFAULT_SYSTEM_NAME, type SchoolType } from '@app/shared';
import { createContext, useContext } from 'react';
import { getTerms, type Terms } from './terms';

/** What the UI needs to know about the installation (later filled from `GET /api/config`). */
export interface SchoolConfig {
  schoolType: SchoolType;
  systemName: string;
}

export const SchoolConfigContext = createContext<SchoolConfig>({
  schoolType: 'dai_hoc',
  systemName: DEFAULT_SYSTEM_NAME,
});

export function useSchoolConfig(): SchoolConfig {
  return useContext(SchoolConfigContext);
}

export function useTerms(): Terms {
  return getTerms(useSchoolConfig().schoolType);
}
