import type { MatchRange, SearchAnswerTab } from './types';

export const EXCERPT_BUDGET = 160;
const ELLIPSIS = '…';

function foldCodePoint(char: string): string {
  return char.toLowerCase().replace(/\u03C2/gu, '\u03C3');
}

interface FoldedText {
  text: string;
  starts: number[];
  ends: number[];
}

/** Fold case per code point and keep the original UTF-16 range of every folded unit. */
function foldWithMap(text: string): FoldedText {
  let folded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const char of text) {
    const size = char.length;
    const piece = foldCodePoint(char);
    for (let index = 0; index < piece.length; index += 1) {
      folded += piece[index];
      starts.push(offset);
      ends.push(offset + size);
    }
    offset += size;
  }
  return { text: folded, starts, ends };
}

function foldToken(token: string): string {
  let folded = '';
  for (const char of token) folded += foldCodePoint(char);
  return folded;
}

/** IF-03: trim, split on Unicode whitespace, case-fold and deduplicate literal tokens. */
export function literalTokens(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const piece of trimmed.split(/\s+/u)) {
    if (!piece) continue;
    const folded = foldToken(piece);
    if (!folded || seen.has(folded)) continue;
    seen.add(folded);
    tokens.push(folded);
  }
  return tokens;
}

/** IF-03: literal matches in the original text, longest first at one position, never overlapping. */
export function matchRanges(text: string, tokens: readonly string[]): MatchRange[] {
  if (!text || tokens.length === 0) return [];
  const folded = foldWithMap(text);
  const needles = new Set<string>();
  for (const token of tokens) {
    const needle = foldToken(token);
    if (needle) needles.add(needle);
  }
  if (needles.size === 0) return [];
  const found: MatchRange[] = [];
  for (const needle of needles) {
    let from = 0;
    for (;;) {
      const at = folded.text.indexOf(needle, from);
      if (at < 0) break;
      const start = folded.starts[at]!;
      const end = folded.ends[at + needle.length - 1]!;
      if (end > start) found.push({ start, end });
      from = at + 1;
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const ranges: MatchRange[] = [];
  let lastEnd = -1;
  for (const range of found) {
    if (range.start < lastEnd) continue;
    ranges.push(range);
    lastEnd = range.end;
  }
  return ranges;
}

/** Whether one literal token appears in a single text segment. */
export function containsLiteralToken(text: string, token: string): boolean {
  const needle = foldToken(token);
  if (!needle) return false;
  return foldWithMap(text).text.includes(needle);
}

/** Every token must appear in at least one segment; tokens may occur in different segments. */
export function segmentsContainAllTokens(segments: readonly string[], tokens: readonly string[]): boolean {
  if (tokens.length === 0) return false;
  const needles = tokens.map(foldToken).filter((token) => token.length > 0);
  if (needles.length === 0) return false;
  const foldedSegments = segments.map((segment) => foldWithMap(segment).text);
  return needles.every((needle) => foldedSegments.some((segment) => segment.includes(needle)));
}

export type DeepNodeKind = 'plain' | 'code';

export interface DeepNode {
  kind: DeepNodeKind;
  text: string;
  start: number;
  end: number;
}

export interface DeepProjection {
  text: string;
  nodes: DeepNode[];
}

/**
 * Visible deep-answer projection: remove delimiter backticks only for inline code spans the
 * course renderer recognizes (`/`[^`]+`/g`). Unmatched literal backticks stay.
 */
export function projectDeepText(deep: string): DeepProjection {
  let text = '';
  const nodes: DeepNode[] = [];
  const add = (kind: DeepNodeKind, value: string) => {
    if (!value) return;
    const start = text.length;
    text += value;
    nodes.push({ kind, text: value, start, end: text.length });
  };
  let cursor = 0;
  for (const match of deep.matchAll(/`([^`]+)`/gu)) {
    const index = match.index ?? 0;
    add('plain', deep.slice(cursor, index));
    add('code', match[1] ?? '');
    cursor = index + match[0].length;
  }
  add('plain', deep.slice(cursor));
  return { text, nodes };
}

export interface MappedDeepRange {
  kind: DeepNodeKind;
  nodeIndex: number;
  /** UTF-16 offsets inside that node's text. */
  start: number;
  end: number;
}

/** Map a visible-text range into the plain and inline-code nodes it overlaps. */
export function mapRangeToNodes(range: MatchRange, projection: DeepProjection): MappedDeepRange[] {
  const mapped: MappedDeepRange[] = [];
  projection.nodes.forEach((node, nodeIndex) => {
    const start = Math.max(range.start, node.start);
    const end = Math.min(range.end, node.end);
    if (end <= start) return;
    mapped.push({ kind: node.kind, nodeIndex, start: start - node.start, end: end - node.start });
  });
  return mapped;
}

export interface SearchAnswer {
  one: string;
  pts: readonly string[];
  deep: string;
}

export interface AnswerSegment {
  tab: SearchAnswerTab;
  index: number;
  text: string;
}

/** Visible answer parts in display order: one-liner, each point, then visible deep text. */
export function answerSegments(answer: SearchAnswer): AnswerSegment[] {
  const segments: AnswerSegment[] = [{ tab: 'one', index: 0, text: answer.one }];
  answer.pts.forEach((point, index) => {
    segments.push({ tab: 'pts', index, text: point });
  });
  segments.push({ tab: 'deep', index: 0, text: projectDeepText(answer.deep).text });
  return segments;
}

function codePointIndexAt(text: string, utf16Index: number): number {
  const clamped = Math.max(0, Math.min(text.length, utf16Index));
  return Array.from(text.slice(0, clamped)).length;
}

/**
 * FD6 excerpt window: 160 Unicode code points target, centered on the first hit position when
 * one exists, with ellipses marking omitted text. A complete hit may exceed the budget.
 */
export function excerptForMatch(text: string, ranges: readonly MatchRange[]): string {
  const characters = Array.from(text);
  const length = characters.length;
  if (length === 0) return '';
  if (length <= EXCERPT_BUDGET) return text;
  let hit: MatchRange | null = null;
  for (const range of ranges) {
    if (!hit || range.start < hit.start || (range.start === hit.start && range.end > hit.end)) hit = range;
  }
  let start = 0;
  let end = Math.min(EXCERPT_BUDGET, length);
  if (hit) {
    const hitStart = codePointIndexAt(text, hit.start);
    const hitEnd = Math.max(hitStart, codePointIndexAt(text, hit.end));
    const half = Math.floor(EXCERPT_BUDGET / 2);
    start = hitStart - half;
    if (start < 0) start = 0;
    end = start + EXCERPT_BUDGET;
    if (end > length) {
      end = length;
      start = Math.max(0, end - EXCERPT_BUDGET);
    }
    if (hitStart < start) start = hitStart;
    if (hitEnd > end) end = hitEnd;
    if (start < 0) start = 0;
    if (end > length) end = length;
  }
  const body = characters.slice(start, end).join('');
  return `${start > 0 ? ELLIPSIS : ''}${body}${end < length ? ELLIPSIS : ''}`;
}

export interface AnswerExcerpt {
  text: string;
  tab: SearchAnswerTab;
}

/** Pick the first matching answer part in order, otherwise fall back to the one-liner. */
export function excerptAnswer(answer: SearchAnswer, tokens: readonly string[]): AnswerExcerpt {
  for (const segment of answerSegments(answer)) {
    if (!segment.text) continue;
    const ranges = matchRanges(segment.text, tokens);
    if (ranges.length > 0) return { text: excerptForMatch(segment.text, ranges), tab: segment.tab };
  }
  return { text: excerptForMatch(answer.one, []), tab: 'one' };
}
