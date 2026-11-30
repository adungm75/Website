import type { DraftSource } from '@app/shared';

/** Where a draft came from, as G4 says it. */
export const SOURCE_LABELS: Record<DraftSource, string> = {
  dan: 'Dán văn bản',
  word: 'File Word',
  excel: 'File Excel',
  ai: 'Trợ lý AI',
};
