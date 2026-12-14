export const DECK_NAME_MAX = 12;

/** Theme dedup key used by the database (P0 §5.8). */
export function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/** Trimmed theme name length in Unicode code points. */
export function deckNameLength(name: string): number {
  return Array.from(name.trim()).length;
}

export function deckNameValid(name: string): boolean {
  const length = deckNameLength(name);
  return length >= 1 && length <= DECK_NAME_MAX;
}