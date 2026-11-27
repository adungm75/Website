import type { Term } from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { apiFetch, type ApiError } from './api';
import { useMe } from './session';
import { pickTerm, SelectedTermContext, type SelectedTermValue } from './selected-term';

/** One remembered term per account, so a shared computer does not hand over someone's choice. */
const storageKey = (userId: string | undefined) => `selectedTermId:${userId ?? ''}`;

// The choice is a convenience of this browser: losing it only brings back the default.
function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStored(key: string, termId: string): void {
  try {
    window.localStorage.setItem(key, termId);
  } catch {
    // Private mode or blocked storage: the choice lasts until the page is closed.
  }
}

/**
 * Holds the term chosen in the staff top bar (section 8.2, US-13). It lives in the staff shell,
 * so the choice survives moving between pages, and is remembered by the browser for next time.
 */
export function SelectedTermProvider({ children }: { children: ReactNode }) {
  const terms = useQuery<Term[], ApiError>({
    queryKey: ['terms'],
    queryFn: ({ signal }) => apiFetch<Term[]>('/terms', { signal }),
    staleTime: 60_000,
  });
  // The staff shell only renders once the session is known, so the id is there from the start.
  const key = storageKey(useMe().data?.id);
  const [chosenId, setChosenId] = useState(() => readStored(key));
  const value: SelectedTermValue = {
    terms,
    term: pickTerm(terms.data, chosenId),
    select(termId) {
      setChosenId(termId);
      writeStored(key, termId);
    },
  };
  return <SelectedTermContext.Provider value={value}>{children}</SelectedTermContext.Provider>;
}
