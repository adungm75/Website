import { useEffect } from 'react';
import { useSchoolConfig } from './school-config';

/** Sets the browser tab title to "<page> · <system name>". */
export function usePageTitle(title?: string): void {
  const { systemName } = useSchoolConfig();
  useEffect(() => {
    document.title = title ? `${title} · ${systemName}` : systemName;
  }, [title, systemName]);
}
