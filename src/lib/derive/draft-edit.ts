import type { DraftEditValues, DraftRow } from '@/lib/view/types';

export const DRAFT_LIMITS = { q: 200, one: 500, pts: 1000, deep: 1000, quote: 300 } as const;

export function charCount(value: string): number {
  return Array.from(value).length;
}

export function draftCanSave(values: DraftEditValues): boolean {
  return values.q.trim().length > 0 && values.one.trim().length > 0 && values.quote.trim().length > 0;
}

export interface NormalizedDraft {
  q: string;
  one: string;
  pts: string[];
  deep: string;
  quote: string;
}

/** Server-side normalisation and quota check; null means invalid. */
export function normalizeDraft(values: DraftEditValues): NormalizedDraft | null {
  const q = values.q.replace(/\s*\n\s*/gu, ' ').trim();
  const one = values.one.replace(/\r\n?/gu, '\n').trim();
  const deep = values.deep.replace(/\r\n?/gu, '\n').trim();
  const quote = values.quote.replace(/\r\n?/gu, '\n').trim();
  const pts = values.ptsText.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!q || !one || !quote) return null;
  if (charCount(q) > DRAFT_LIMITS.q || charCount(one) > DRAFT_LIMITS.one) return null;
  if (charCount(values.ptsText) > DRAFT_LIMITS.pts || charCount(deep) > DRAFT_LIMITS.deep) return null;
  if (charCount(quote) > DRAFT_LIMITS.quote) return null;
  return { q, one, pts, deep, quote };
}

export function draftValues(row: DraftRow): DraftEditValues {
  return {
    q: row.q,
    one: row.one ?? row.a,
    ptsText: (row.pts ?? []).join('\n'),
    deep: row.deep ?? '',
    quote: row.quote,
  };
}

export type QuoteState = 'ok' | 'changed' | 'missing';

export function quoteState(initialQuote: string, currentQuote: string, initiallyVerified: boolean): QuoteState {
  const changed = currentQuote.trim() !== initialQuote.trim();
  if (changed) return 'changed';
  return initiallyVerified ? 'ok' : 'missing';
}
export class SaveRefused extends Error {
  constructor(readonly text: string) {
    super(text);
    this.name = 'SaveRefused';
  }
}

export function cardCanSave(values: DraftEditValues, needsQuote: boolean): boolean {
  return values.q.trim().length > 0 && values.one.trim().length > 0 &&
    (!needsQuote || values.quote.trim().length > 0);
}

export function normalizeCard(
  values: DraftEditValues,
  stored: { q: string; one: string; pts: string[]; deep: string; quote: string } | null,
  needsQuote: boolean,
): NormalizedDraft | null {
  const q = values.q.replace(/\s*\n\s*/gu, ' ').trim();
  const one = values.one.replace(/\r\n?/gu, '\n').trim();
  const deep = values.deep.replace(/\r\n?/gu, '\n').trim();
  const quote = values.quote.replace(/\r\n?/gu, '\n').trim();
  const pts = values.ptsText.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!q || !one) return null;
  if (needsQuote && !quote) return null;
  const max = (limit: number, saved: string | undefined) =>
    Math.max(limit, saved ? charCount(saved) : 0);
  if (charCount(q) > max(DRAFT_LIMITS.q, stored?.q)) return null;
  if (charCount(one) > max(DRAFT_LIMITS.one, stored?.one)) return null;
  if (charCount(values.ptsText) > max(DRAFT_LIMITS.pts, stored?.pts.join('\n'))) return null;
  if (charCount(deep) > max(DRAFT_LIMITS.deep, stored?.deep)) return null;
  if (needsQuote && charCount(quote) > max(DRAFT_LIMITS.quote, stored?.quote)) return null;
  return { q, one, pts, deep, quote: needsQuote ? quote : '' };
}
