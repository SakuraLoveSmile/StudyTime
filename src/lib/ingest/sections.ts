/** 统一的节结构：原文里的字符区间，PDF 另带页码范围。 */
export interface Section {
  idx: number;
  title: string;
  start: number;
  end: number;
  pageStart?: number;
  pageEnd?: number;
}

export interface ExtractedSource {
  title: string;
  /** 提取后的正文（Markdown 文本）。 */
  text: string;
  /** 非空白字符数。 */
  chars: number;
  sections: Section[];
  /** PDF 才有：每页在 text 里的起始下标，第 i 项是第 i+1 页。 */
  pageStarts?: number[];
}

export interface PageRange {
  title: string;
  pageStart: number;
  pageEnd: number;
}

export const PDF_PAGES_PER_SECTION = 10;

const HEADING = /^(#{2,3})[ \t]+(.+?)[ \t]*#*[ \t]*$/u;

/** 按 Markdown 的二级、三级标题分节；没有标题就整篇一节。 */
export function splitByHeadings(text: string, fallbackTitle: string): Section[] {
  const headings: { title: string; start: number }[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    const match = HEADING.exec(line);
    if (match) headings.push({ title: match[2]?.trim() ?? '', start: offset });
    offset += line.length + 1;
  }
  if (headings.length === 0) {
    return [{ idx: 1, title: fallbackTitle, start: 0, end: text.length }];
  }
  return headings.map((heading, index) => ({
    idx: index + 1,
    title: heading.title,
    start: index === 0 ? 0 : heading.start,
    end: index + 1 < headings.length ? headings[index + 1]!.start : text.length,
  }));
}

/** 没有书签的 PDF：每 10 页一节，节名写页码范围。 */
export function pageRangeTitle(pageStart: number, pageEnd: number): string {
  return `第 ${pageStart}–${pageEnd} 页`;
}

export function defaultPageRanges(totalPages: number): PageRange[] {
  const ranges: PageRange[] = [];
  for (let start = 1; start <= totalPages; start += PDF_PAGES_PER_SECTION) {
    const end = Math.min(start + PDF_PAGES_PER_SECTION - 1, totalPages);
    ranges.push({ title: pageRangeTitle(start, end), pageStart: start, pageEnd: end });
  }
  return ranges;
}

/** 字符下标落在第几页（1 起，SPEC §5.13 的 where.page）。 */
export function pageOfOffset(pageStarts: number[], offset: number): number {
  if (pageStarts.length === 0) return 1;
  let page = 1;
  for (let index = 0; index < pageStarts.length; index += 1) {
    if (pageStarts[index]! <= offset) page = index + 1;
    else break;
  }
  return page;
}

/** 把按页范围的节换算成拼接后正文里的字符区间。 */
export function sectionsFromPageRanges(
  pageStarts: number[],
  totalChars: number,
  ranges: PageRange[],
): Section[] {
  return ranges.map((range, index) => {
    const next = ranges[index + 1];
    return {
      idx: index + 1,
      title: range.title,
      start: pageStarts[range.pageStart - 1] ?? 0,
      end: next ? (pageStarts[next.pageStart - 1] ?? totalChars) : totalChars,
      pageStart: range.pageStart,
      pageEnd: range.pageEnd,
    };
  });
}