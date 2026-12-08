import { t } from '@/copy/zh-CN';
import type { SourceKind } from '@/lib/view/types';

/** 引用前后文各取多少字（SPEC §5.13）。 */
export const CONTEXT_CHARS = 60;

const SENTENCE_END = ['。', '！', '？', '.', '!', '?'];

/** 全角标点统一到半角（NFKC 不管这一批 CJK 标点）。 */
const PUNCTUATION: Record<string, string> = {
  '，': ',',
  '。': '.',
  '、': ',',
  '：': ':',
  '；': ';',
  '！': '!',
  '？': '?',
  '（': '(',
  '）': ')',
  '【': '[',
  '】': ']',
  '《': '<',
  '》': '>',
  '「': '"',
  '」': '"',
  '『': '"',
  '』': '"',
  '“': '"',
  '”': '"',
  '‘': "'",
  '’': "'",
  '—': '-',
  '–': '-',
  '－': '-',
  '～': '~',
  '·': '.',
  '・': '.',
};

/** 非空白字符数（SPEC §5.7 的 chars）。 */
export function nonWhitespaceChars(text: string): number {
  return text.replace(/\s/gu, '').length;
}

function foldChar(char: string): string {
  return Array.from(char.normalize('NFKC').toLowerCase())
    .map((folded) => PUNCTUATION[folded] ?? folded)
    .join('');
}

export interface NormalizedText {
  text: string;
  /** 归一化结果第 i 个字符在原文中从哪个下标开始。 */
  starts: number[];
  /** 归一化结果第 i 个字符在原文中到哪个下标结束（不含）。 */
  ends: number[];
}

/** SPEC §5.10：NFKC、合并空白、全角半角标点统一、大小写折叠，并保留回原文的偏移。 */
export function normalizeWithMap(text: string): NormalizedText {
  let out = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  let space: { start: number; end: number } | null = null;
  for (const char of text) {
    const size = char.length;
    if (/\s/u.test(char)) {
      if (out.length > 0 && space === null) space = { start: offset, end: offset + size };
    } else {
      if (space) {
        out += ' ';
        starts.push(space.start);
        ends.push(space.end);
        space = null;
      }
      const folded = foldChar(char);
      for (let index = 0; index < folded.length; index += 1) {
        out += folded[index];
        starts.push(offset);
        ends.push(offset + size);
      }
    }
    offset += size;
  }
  return { text: out, starts, ends };
}

export function normalizeText(text: string): string {
  return normalizeWithMap(text).text;
}

export interface QuoteMatch {
  verified: boolean;
  /** 原文中的起始下标；未通过校验时为 -1。 */
  start: number;
  /** 原文中的结束下标（不含）；未通过校验时为 -1。 */
  end: number;
}

const MISSING: QuoteMatch = { verified: false, start: -1, end: -1 };

/** 归一化后判断引用是否是原文的子串，偏移映射回原文。 */
export function findQuote(text: string, quote: string): QuoteMatch {
  const needle = normalizeText(quote);
  if (!needle) return MISSING;
  const haystack = normalizeWithMap(text);
  const at = haystack.text.indexOf(needle);
  if (at < 0) return MISSING;
  return {
    verified: true,
    start: haystack.starts[at],
    end: haystack.ends[at + needle.length - 1],
  };
}

export interface QuoteContext { before: string; after: string }
export interface QuoteContextOptions { sectionStarts?: number[] }

const EDGE_MARKER_LEAD = /^\s*(?:(?:\d+[.)]|[-*+•]|\[\^?\d+\])(?:\s+|$))+/u;
const EDGE_MARKER_TRAIL = /(?:(?:^|\s)(?:\d+[.)]|[-+•]|\[\^?\d+\])\s*)+$/u;

function trimQuoteEdges(text: string): string {
  return text.replace(EDGE_MARKER_LEAD, '').replace(EDGE_MARKER_TRAIL, '').trim();
}

function firstHeadingStart(text: string): number {
  const match = /^#{1,6}\s*/gmu.exec(text);
  return match ? match.index : -1;
}

function lastHeadingEnd(text: string): number {
  let end = -1;
  for (const match of text.matchAll(/^#{1,6}\s*/gmu)) end = (match.index ?? 0) + match[0].length;
  return end;
}

function lastSentenceEnd(text: string): number {
  let found = -1;
  for (const mark of SENTENCE_END) {
    const at = text.lastIndexOf(mark);
    if (at > found) found = at;
  }
  return found;
}

function firstSentenceEnd(text: string): number {
  let found = -1;
  for (const mark of SENTENCE_END) {
    const at = text.indexOf(mark);
    if (at >= 0 && (found < 0 || at < found)) found = at;
  }
  return found;
}

/**
 * 引用前后各取 60 字；窗口外侧的半句按句末标点切掉，只留完整句子（SPEC §5.13）。
 * 节边界/ Markdown 标题处截断；边缘纯脚注/列表标记修剪。
 */
export function quoteContext(
  text: string,
  start: number,
  end: number,
  options: QuoteContextOptions = {},
): QuoteContext {
  const starts = (options.sectionStarts ?? [])
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);
  const currentStart = starts.filter((value) => value <= start).at(-1) ?? 0;
  const nextStart = starts.find((value) => value > end) ?? text.length;
  const beforeWindow = text.slice(Math.max(0, start - CONTEXT_CHARS, currentStart), Math.max(0, start));
  const afterWindow = text.slice(end, Math.min(text.length, end + CONTEXT_CHARS, nextStart));
  const beforeHeadingEnd = lastHeadingEnd(beforeWindow);
  const beforeBody = beforeHeadingEnd >= 0 ? beforeWindow.slice(beforeHeadingEnd) : beforeWindow;
  const cutIn = firstSentenceEnd(beforeBody);
  const before = trimQuoteEdges((cutIn >= 0 ? beforeBody.slice(cutIn + 1) : beforeBody).trimStart());
  const afterHeadingStart = firstHeadingStart(afterWindow);
  const afterBody = afterHeadingStart >= 0 ? afterWindow.slice(0, afterHeadingStart) : afterWindow;
  const cutOut = lastSentenceEnd(afterBody);
  const after = trimQuoteEdges((cutOut >= 0 ? afterBody.slice(0, cutOut + 1) : afterBody).trimEnd());
  return { before, after };
}

export interface OriginSource {
  kind: SourceKind;
  url?: string | null;
  fileName?: string | null;
}

/** 网页去掉协议、www.、查询串、锚点和末尾斜杠（SPEC §5.12）。 */
export function webOrigin(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.host.replace(/^www\./i, '');
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${host}${path}`;
  } catch {
    return url;
  }
}

export function sourceOrigin(source: OriginSource): string {
  if (source.kind === 'text') return t('lesson.origin.text');
  if (source.kind === 'pdf') return source.fileName ?? '';
  return webOrigin(source.url ?? '');
}