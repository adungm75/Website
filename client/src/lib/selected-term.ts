import type { Term } from '@app/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import type { ApiError } from './api';

export interface SelectedTermValue {
  /** `GET /api/terms`, newest first. */
  terms: UseQueryResult<Term[], ApiError>;
  /** The term every staff list filters by; undefined while loading or when none exists. */
  term: Term | undefined;
  select(termId: string): void;
}

/** Filled by `SelectedTermProvider` in the staff shell. */
export const SelectedTermContext = createContext<SelectedTermValue | null>(null);

/** The remembered term if it still exists, otherwise the newest running one, otherwise the newest. */
export function pickTerm(terms: Term[] | undefined, rememberedId: string | null): Term | undefined {
  return (
    terms?.find((term) => term.id === rememberedId) ??
    terms?.find((term) => term.status === 'dang_hoc') ??
    terms?.[0]
  );
}

/** The term picked in the staff top bar (US-13); only inside the staff shell. */
export function useSelectedTerm(): SelectedTermValue {
  const value = useContext(SelectedTermContext);
  if (!value) throw new Error('useSelectedTerm must be used inside SelectedTermProvider');
  return value;
}

/** "Học kì 1 · 2026–2027" */
export const termLabel = (term: Term) => `${term.name} · ${term.academicYearName}`;
