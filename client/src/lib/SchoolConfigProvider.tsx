import { useMemo, type ReactNode } from 'react';
import {
  DEFAULT_SCHOOL_CONFIG,
  SchoolConfigContext,
  usePublicConfig,
  type SchoolConfig,
} from './school-config';

/**
 * Feeds the wording of the whole app from the server. Until the answer arrives (or if it never
 * does) the defaults apply, so no screen has to wait for it.
 */
export function SchoolConfigProvider({ children }: { children: ReactNode }) {
  const { data } = usePublicConfig();
  const value = useMemo<SchoolConfig>(
    () =>
      data ? { schoolType: data.schoolType, systemName: data.systemName } : DEFAULT_SCHOOL_CONFIG,
    [data],
  );
  return <SchoolConfigContext.Provider value={value}>{children}</SchoolConfigContext.Provider>;
}
