import { t } from '@/copy/zh-CN';
import { monthDay } from '@/lib/format/date';
import { formatInt } from '@/lib/format/number';
import type { CardView, LessonView, MasteryLevel, PdfPageLocation, Where } from '@/lib/view/types';

const MAX_CONTEXT = 60;
const SENTENCE_END = new Set(['。', '！', '？', '.', '!', '?']);

const IMAGE = /!\[[^\]]*\]\([^)）]*[)）]/gu;
const LINK = /\[([^\]]*)\]\([^)）]*[)）]/gu;
const RESIDUAL_IMAGE = /(?:[^\s()]+\.(?:png|jpe?g|gif|webp|svg)|(?:png|jpe?g|gif|webp))[)）]/giu;
const BLOCKQUOTE = /^\s*>{1,}\s?/gmu;
const CODE_FENCE = /^[ \t]*(?:```|~~~)[^\n]*$/gmu;
const HEADING = /^#{1,6}\s*/gmu;
const UNDERSCORE_EMPHASIS = /(?<!\\)(?<![\p{L}\p{N}_])_{1,2}([^_\n]+?)_{1,2}(?![\p{L}\p{N}_])/gu;
const EMPHASIS = /(?<!\\)(?:\*\*|~~|`|\*)/gu;
const ESCAPE = /\\([\\`*_{}\[\]()#+\-.!>])/gu;
const EDGE_MARKER_LEAD = /^\s*(?:(?:\d+[.)]|[-*+•]|\[\^?\d+\])(?:\s+|$))+/u;
const EDGE_MARKER_TRAIL = /(?:(?:^|\s)(?:\d+[.)]|[-+•]|\[\^?\d+\])\s*)+$/u;

function normalizeSectionTitle(value: string): string {
  return value.replace(/^#{1,6}\s*/u, '').replace(/^\s*\d+[.)、]\s*/u, '').trim();
}

function stripDuplicateTitle(text: string, heading?: string): string {
  if (!heading) return text;
  const title = normalizeSectionTitle(heading);
  if (!title) return text;
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const prefix = new RegExp(`^\\s*(?:#{1,6}\\s*)?(?:\\d+[.)、]\\s*)?${escaped}\\s*[：:，,、]?\\s*`, 'u');
  let result = text;
  for (let i = 0; i < 3; i += 1) {
    const next = result.replace(prefix, '');
    if (next === result) break;
    result = next;
  }
  return result;
}

/** Source quotes are displayed as plain text; the stored quote stays verbatim for verification. */
export function cleanQuoteText(raw: string, heading?: string): string {
  let text = raw
    .replace(BLOCKQUOTE, '')
    .replace(CODE_FENCE, '')
    .replace(IMAGE, '')
    .replace(LINK, '$1')
    .replace(RESIDUAL_IMAGE, ' ')
    .replace(HEADING, '')
    .replace(UNDERSCORE_EMPHASIS, '$1')
    .replace(EMPHASIS, '')
    .replace(/\s+/gu, ' ')
    .trim();
  text = stripDuplicateTitle(text, heading);
  text = text
    .replace(EDGE_MARKER_LEAD, '')
    .replace(EDGE_MARKER_TRAIL, '')
    .trim()
    .replace(ESCAPE, '$1')
    .trim();
  return text
    .replace(/^(?:png|jpe?g|gif|webp)[)）]\s*/iu, '')
    .replace(/\s*(?:png|jpe?g|gif|webp)[)）]$/iu, '')
    .trim();
}

function cleanQuoteAfter(raw: string, heading?: string): string {
  const trimmed = raw.trim();
  if (!trimmed || /^#{1,6}\s*/u.test(trimmed)) return '';
  const cleaned = cleanQuoteText(trimmed);
  if (!cleaned) return '';
  if (heading && cleaned === cleanQuoteText(heading)) return '';
  return cleanQuoteText(contextAfter(cleaned));
}

const SCRIPT_BLOCK = /<script\b[^>]*>[\s\S]*?<\/script>/giu;
const STYLE_BLOCK = /<style\b[^>]*>[\s\S]*?<\/style>/giu;
const HTML_COMMENT = /<!--[\s\S]*?-->/gu;
const HTML_TAG = /<\/?[a-zA-Z][^>]*>/gu;

function sanitizeMarkdownLine(line: string): string {
  return line
    .replace(IMAGE, '')
    .replace(LINK, '$1')
    .replace(RESIDUAL_IMAGE, ' ')
    .replace(HTML_TAG, '')
    .replace(/^#{1,6}\s*/u, '');
}

function trimMarkdownEdges(text: string): string {
  return text
    .replace(/\n+(?:\s*(?:\d+[.)]|[-*+]|\[\^?\d+\])\s*)+$/u, '')
    .replace(/(?:\s+(?:\d+[.)]|\[\^?\d+\]))+\s*$/u, '')
    .replace(/^(?:\s*(?:\d+[.)]|[-*+]|\[\^?\d+\])\s*\n)+/u, '')
    .replace(/^(?:png|jpe?g|gif|webp)[)）]\s*/iu, '')
    .replace(/\s*(?:png|jpe?g|gif|webp)[)）]$/iu, '')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

/**
 * Sanitized Markdown subset for the source quote block. Structural markers
 * (emphasis, code, fences, blockquote, lists) stay for the renderer.
 */
export function prepareQuoteMarkdown(raw: string, heading?: string): string {
  const source = raw
    .replace(SCRIPT_BLOCK, '')
    .replace(STYLE_BLOCK, '')
    .replace(HTML_COMMENT, '')
    .replace(/\r\n?/gu, '\n');
  let fence: string | null = null;
  const lines = source.split('\n').map((line) => {
    const fenceMatch = /^\s*(```|~~~)/u.exec(line);
    if (fence) {
      if (fenceMatch && line.trimStart().startsWith(fence)) fence = null;
      return line.replace(/[ \t]+$/u, '');
    }
    if (fenceMatch) {
      fence = fenceMatch[1]!;
      return line.replace(/[ \t]+$/u, '');
    }
    if (/^(?: {4}|\t)/u.test(line)) return line.replace(/[ \t]+$/u, '');
    const quote = /^(\s*>+\s?)(.*)$/u.exec(line);
    if (quote) return `${quote[1]}${sanitizeMarkdownLine(quote[2]!)}`.replace(/[ \t]+$/u, '');
    const list = /^(\s*(?:[-*+]|\d+[.)])\s+)(.*)$/u.exec(line);
    if (list) return `${list[1]}${sanitizeMarkdownLine(list[2]!)}`.replace(/[ \t]+$/u, '');
    return sanitizeMarkdownLine(line).replace(/[ \t]+$/u, '');
  });
  return trimMarkdownEdges(stripDuplicateTitle(lines.join('\n'), heading));
}

function prepareQuoteMarkdownAfter(raw: string, heading?: string): string {
  const trimmed = raw.trim();
  if (!trimmed || /^#{1,6}\s*/u.test(trimmed)) return '';
  const prepared = prepareQuoteMarkdown(trimmed);
  if (!prepared) return '';
  if (heading && cleanQuoteText(prepared) === cleanQuoteText(heading)) return '';
  return prepared;
}

/** Markdown-subset parts for SourceQuote; the stored quote remains untouched. */
export function quoteMarkdownParts(card: CardView) {
  const heading = card.where.kind === 'section' ? card.where.title : undefined;
  return {
    verified: card.quote.verified,
    before: card.quote.verified ? prepareQuoteMarkdown(card.quote.before) : '',
    text: prepareQuoteMarkdown(card.quote.text, heading),
    after: card.quote.verified ? prepareQuoteMarkdownAfter(card.quote.after, heading) : '',
  };
}

export function lessonCrumb(view: LessonView): string {
  return t('lesson.crumb', { deck: view.deck });
}

// SPEC §5.12: web origin without scheme, www., query, hash and trailing slash;
// a PDF shows its file name; pasted text shows lesson.origin.text.
export function sourceOrigin(view: LessonView): string {
  if (view.kind === 'text') return t('lesson.origin.text');
  if (view.kind === 'pdf') return view.origin;
  const raw = view.url ?? view.origin;
  try {
    const url = new URL(raw);
    return `${url.host.replace(/^www\./i, '')}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return raw.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  }
}

export function lessonSource(view: LessonView, now = new Date()): string {
  return t('lesson.source', {
    origin: sourceOrigin(view),
    type: t(`material.${view.material}`),
    date: monthDay(view.importedOn, now),
  });
}

export function whereText(where: Where): string {
  return where.kind === 'section'
    ? t('source.where.section', { n: formatInt(where.n), title: where.title })
    : t('source.where.page', { page: formatInt(where.page) });
}

export function difficultyDots(difficulty: CardView['difficulty']): string {
  return '●'.repeat(difficulty) + '○'.repeat(3 - difficulty);
}

export function masteryText(level: MasteryLevel): string {
  return t(`mastery.${level}`);
}

export function masteryRow(mastery: LessonView['mastery']) {
  return {
    items: [
      { level: 2 as const, text: t('lesson.mastery.mastered', { count: formatInt(mastery.mastered) }) },
      { level: 1 as const, text: t('lesson.mastery.learning', { count: formatInt(mastery.learning) }) },
      { level: 0 as const, text: t('lesson.mastery.new', { count: formatInt(mastery.new) }) },
    ],
    total: t('lesson.mastery.total', { count: formatInt(mastery.total) }),
  };
}

export function tocRows(sections: LessonView['sections']) {
  return sections.map(section => ({ id: section.id, title: section.title, count: formatInt(section.count) }));
}

export function cheatRows(sections: LessonView['sections']) {
  return sections.flatMap(section => section.cards.map((card, i) => ({
    id: card.id, anchor: i === 0 ? section.id : undefined, q: card.q, one: card.one,
  })));
}

function lastWindow(text: string): string[] {
  const characters = Array.from(text);
  return characters.slice(Math.max(0, characters.length - MAX_CONTEXT));
}

// Up to 60 characters before the quote, starting after the last sentence end inside the window.
function contextBefore(text: string): string {
  const window = lastWindow(text);
  let start = 0;
  window.forEach((character, index) => {
    if (SENTENCE_END.has(character)) start = index + 1;
  });
  return window.slice(start).join('');
}

// Up to 60 characters after the quote, ending at the first sentence end inside the window.
function contextAfter(text: string): string {
  const window = Array.from(text).slice(0, MAX_CONTEXT);
  const end = window.findIndex(character => SENTENCE_END.has(character));
  return (end < 0 ? window : window.slice(0, end + 1)).join('');
}

export function quoteParts(card: CardView) {
  return {
    verified: card.quote.verified,
    before: card.quote.verified ? cleanQuoteText(contextBefore(cleanQuoteText(card.quote.before))) : '',
    text: cleanQuoteText(card.quote.text, card.where.kind === 'section' ? card.where.title : undefined),
    after: card.quote.verified
      ? cleanQuoteAfter(card.quote.after, card.where.kind === 'section' ? card.where.title : undefined)
      : '',
  };
}

export function quoteMeta(card: CardView): string {
  return t(card.quote.verified ? 'lesson.orig.meta' : 'lesson.orig.meta.unverified', {
    where: whereText(card.where),
  });
}

export function sourceButtonText(card: CardView, open: boolean, neutral = false): string {
  if (open) return t('lesson.source.close');
  return neutral ? t('lesson.pdf.sourceOpen') : t('lesson.source.open', { where: whereText(card.where) });
}

/** Missing DTO provenance is unknown (ARCHITECTURE IF-01 / §4). */
export function pdfLocation(card: CardView): PdfPageLocation {
  return card.pdfPageLocation ?? { kind: 'unknown' };
}

const STORED_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\.pdf)?$/i;
const UNSAFE_TITLE = /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069/\\]/u;

/** PD-TITLE comes only from the trimmed lesson title when safe, otherwise the localized fallback. */
export function safePreviewTitle(title: string): string {
  const trimmed = title.trim();
  if (!trimmed || UNSAFE_TITLE.test(trimmed) || STORED_UUID.test(trimmed)) return t('lesson.pdf.title');
  return trimmed;
}

export interface QuoteLink { href: string; label: string }

// P1-08: PDF citations open the in-course viewer (native button); quoteLink keeps web/text behavior.
export function quoteLink(view: LessonView, card: CardView): QuoteLink | undefined {
  if (view.kind === 'text' || view.kind === 'pdf') return undefined;
  if (!view.url || !/^https?:\/\//i.test(view.url)) return undefined;
  if (!card.quote.verified) return { href: view.url, label: view.url };
  const fragment = encodeURIComponent(card.quote.text).replaceAll('-', '%2D');
  return { href: `${view.url.split('#')[0]}#:~:text=${fragment}`, label: t('lesson.orig.web') };
}

/** IF-26: only the answer tabs that have content (SPEC §5.11). */
export function answerTabs(card: Pick<CardView, 'pts' | 'deep'>): ('one' | 'pts' | 'deep')[] {
  const tabs: ('one' | 'pts' | 'deep')[] = ['one'];
  if (card.pts.length > 0) tabs.push('pts');
  if (card.deep.trim().length > 0) tabs.push('deep');
  return tabs;
}
