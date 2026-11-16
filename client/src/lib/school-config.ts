import { DEFAULT_SYSTEM_NAME, type PublicConfig, type SchoolType } from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import { apiFetch } from './api';
import { getTerms, type Terms } from './terms';

/** What the UI needs to know about the installation to word and name itself. */
export interface SchoolConfig {
  schoolType: SchoolType;
  systemName: string;
}

export const DEFAULT_SCHOOL_CONFIG: SchoolConfig = {
  schoolType: 'dai_hoc',
  systemName: DEFAULT_SYSTEM_NAME,
};

/** Filled from the server by `SchoolConfigProvider`. */
export const SchoolConfigContext = createContext<SchoolConfig>(DEFAULT_SCHOOL_CONFIG);

/** `GET /api/config`: school type, system name and the sign-in methods that are switched on. */
export function usePublicConfig() {
  return useQuery({
    queryKey: ['config'],
    queryFn: ({ signal }) => apiFetch<PublicConfig>('/config', { signal }),
    staleTime: 5 * 60_000,
  });
}

export function useSchoolConfig(): SchoolConfig {
  return useContext(SchoolConfigContext);
}

export function useTerms(): Terms {
  return getTerms(useSchoolConfig().schoolType);
}
