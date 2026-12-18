// Pure quote matcher for the current PDF page (ARCHITECTURE IF-04 / §6.1, AB-03: no imports).

export interface TextRun {
  text: string;
  hasEOL?: boolean;
}

export interface Quote {
  text: string;
  before: string;
  after: string;
  verified: boolean;
}

export type PdfPageLocationLike =
  | { kind: 'known'; page: number }
  | { kind: 'unknown' }
  | { kind: 'invalid' };

/** Zero-based run index and half-open UTF-16 offsets in that run's original text. */
export interface MatchRange {
  runIndex: number;
  start: number;
  end: number;
}

const GRAPHEME = new Intl.Segmenter('und', { granularity: 'grapheme' });
const WHITESPACE = /^\p{White_Space}+$/u;

interface Span {
  runIndex: number;
  start: number;
  end: number;
}

function mergeSpans(spans: readonly Span[]): Span[] {
  if (spans.length === 0) return [];
  const sorted = [...spans].sort((a, b) => a.runIndex - b.runIndex || a.start - b.start || a.end - b.end);
  const merged: Span[] = [];
  for (const span of sorted) {
    const last = merged[merged.length - 1];
    if (last && last.runIndex === span.runIndex && span.start <= last.end) {
      if (span.end > last.end) last.end = span.end;
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}

interface NormalizedPage {
  text: string;
  maps: Span[][];
}

function collect(spans: Span[], target: Span[]): void {
  for (const span of spans) target.push(span);
}

function originSpans(origins: readonly (Span | null)[]): Span[] {
  return mergeSpans(origins.filter((item): item is Span => item !== null));
}

/**
 * Join runs in reading order (explicit EOL newline at hasEOL, no implicit spaces),
 * segment graphemes across runs, NFC each cluster, collapse contiguous Unicode
 * whitespace to one space, and keep reverse maps to original run intervals.
 */
function normalizePage(runs: readonly TextRun[]): NormalizedPage {
  let combined = '';
  const origins: (Span | null)[] = [];
  runs.forEach((run, runIndex) => {
    for (let index = 0; index < run.text.length; index += 1) {
      combined += run.text[index];
      origins.push({ runIndex, start: index, end: index + 1 });
    }
    if (run.hasEOL) {
      combined += '\n';
      origins.push(null);
    }
  });

  let text = '';
  const maps: Span[][] = [];
  let whitespace: Span[] | null = null;

  const flushWhitespace = () => {
    if (whitespace === null) return;
    text += ' ';
    maps.push(whitespace);
    whitespace = null;
  };

  for (const part of GRAPHEME.segment(combined)) {
    const start = part.index;
    const end = start + part.segment.length;
    const clusterOrigins = originSpans(origins.slice(start, end));
    const normalized = part.segment.normalize('NFC');
    if (WHITESPACE.test(normalized)) {
      if (whitespace === null) whitespace = [];
      collect(clusterOrigins, whitespace);
      continue;
    }
    flushWhitespace();
    text += normalized;
    const spanCopy = clusterOrigins.map((span) => ({ ...span }));
    for (let index = 0; index < normalized.length; index += 1) {
      maps.push(spanCopy);
    }
  }
  flushWhitespace();
  return { text, maps };
}

/** Normalize a query or context string the same way, trimming outer spaces after collapse. */
function normalizeQuery(input: string): string {
  let text = '';
  let pendingSpace = false;
  for (const part of GRAPHEME.segment(input)) {
    const normalized = part.segment.normalize('NFC');
    if (WHITESPACE.test(normalized)) {
      pendingSpace = text.length > 0;
      continue;
    }
    if (pendingSpace) {
      text += ' ';
      pendingSpace = false;
    }
    text += normalized;
  }
  return text;
}

function sideMatches(page: string, start: number, end: number, left: string, right: string): boolean {
  if (left) {
    const before = page.slice(0, start);
    const ok = before.endsWith(left)
      || (start > 0 && page[start - 1] === ' ' && before.slice(0, -1).endsWith(left));
    if (!ok) return false;
  }
  if (right) {
    const after = page.slice(end);
    const ok = after.startsWith(right)
      || (after.startsWith(' ') && after.slice(1).startsWith(right));
    if (!ok) return false;
  }
  return true;
}

export function matchQuote(
  runs: readonly TextRun[],
  quote: Quote,
  location: PdfPageLocationLike,
): MatchRange[] | null {
  if (!location || location.kind !== 'known') return null;
  if (!Number.isSafeInteger(location.page) || location.page < 1) return null;
  if (!quote.verified) return null;

  const needle = normalizeQuery(quote.text);
  if (!needle) return null;

  const page = normalizePage(runs);
  if (!page.text) return null;

  const candidates: number[] = [];
  let at = page.text.indexOf(needle);
  while (at !== -1) {
    candidates.push(at);
    at = page.text.indexOf(needle, at + 1);
  }
  if (candidates.length === 0) return null;

  const left = normalizeQuery(quote.before);
  const right = normalizeQuery(quote.after);

  let chosen: number;
  if (candidates.length === 1) {
    chosen = candidates[0]!;
  } else {
    if (!left && !right) return null;
    const survivors = candidates.filter((start) => sideMatches(page.text, start, start + needle.length, left, right));
    if (survivors.length !== 1) return null;
    chosen = survivors[0]!;
  }

  const spans: Span[] = [];
  for (let index = chosen; index < chosen + needle.length; index += 1) {
    collect(page.maps[index] ?? [], spans);
  }
  const merged = mergeSpans(spans);
  if (merged.length === 0) return null;
  return merged.map(({ runIndex, start, end }) => ({ runIndex, start, end }));
}
