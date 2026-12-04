import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { extractText, getDocumentProxy } from 'unpdf';
import { IngestError, scannedFailure, tooLargeFailure } from './errors';
import { MIN_SOURCE_CHARS } from './extract-web';
import { nonWhitespaceChars } from './normalize';
import {
  defaultPageRanges,
  sectionsFromPageRanges,
  type ExtractedSource,
  type PageRange,
} from './sections';

/** OD6：最大 30 MB。 */
export const MAX_PDF_BYTES = 30 * 1024 * 1024;
/** OD6：最大 300 页。 */
export const MAX_PDF_PAGES = 300;

export interface OutlineEntry {
  title: string;
  page: number;
}

interface OutlineNode {
  title?: string;
  dest?: unknown;
}

/** pdf.js 文档代理里本节用到的部分。 */
export interface PdfDocument {
  numPages: number;
  getOutline(): Promise<OutlineNode[] | null>;
  getDestination(id: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
}

/** 超过 300 页或 30 MB 判 tooLarge（OD6）。 */
export function checkPdfLimits(bytes: number, pages: number): void {
  if (bytes > MAX_PDF_BYTES || pages > MAX_PDF_PAGES) {
    throw new IngestError(tooLargeFailure(pages, bytes));
  }
}

async function destinationPage(document: PdfDocument, dest: unknown): Promise<number | null> {
  if (!dest) return null;
  const resolved = typeof dest === 'string' ? await document.getDestination(dest) : dest;
  if (!Array.isArray(resolved) || resolved.length === 0) return null;
  const first = resolved[0];
  if (typeof first === 'number') return first + 1;
  if (first && typeof first === 'object') return (await document.getPageIndex(first)) + 1;
  return null;
}

/** 顶层书签：标题与起始页（1 起）。取不到书签时为 null。 */
export async function outlineEntries(document: PdfDocument): Promise<OutlineEntry[] | null> {
  let outline: OutlineNode[] | null;
  try {
    outline = await document.getOutline();
  } catch {
    return null;
  }
  if (!outline || outline.length === 0) return null;
  const entries: OutlineEntry[] = [];
  for (const node of outline) {
    const title = node.title?.trim();
    if (!title) continue;
    const page = await destinationPage(document, node.dest);
    if (page === null) continue;
    entries.push({ title, page });
  }
  return entries.length > 0 ? entries : null;
}

/** 有书签按顶层书签分节，没有就每 10 页一节（SPEC §5.7、§5.13）。 */
export function buildPageRanges(totalPages: number, entries: OutlineEntry[] | null): PageRange[] {
  if (!entries || entries.length === 0) return defaultPageRanges(totalPages);
  const sorted = entries
    .filter((entry) => entry.page >= 1 && entry.page <= totalPages)
    .sort((a, b) => a.page - b.page);
  const ranges: PageRange[] = [];
  for (const entry of sorted) {
    const previous = ranges[ranges.length - 1];
    if (previous && entry.page <= previous.pageStart) continue;
    ranges.push({ title: entry.title, pageStart: entry.page, pageEnd: totalPages });
  }
  if (ranges.length === 0) return defaultPageRanges(totalPages);
  ranges[0]!.pageStart = 1;
  ranges.forEach((range, index) => {
    const next = ranges[index + 1];
    range.pageEnd = next ? next.pageStart - 1 : totalPages;
  });
  return ranges;
}

function joinPages(pageTexts: string[]): { text: string; pageStarts: number[] } {
  const parts: string[] = [];
  const pageStarts: number[] = [];
  let offset = 0;
  for (const pageText of pageTexts) {
    const text = pageText.replace(/\r\n?/gu, '\n').trim();
    pageStarts.push(offset);
    parts.push(text);
    offset += text.length + 2;
  }
  return { text: parts.join('\n\n'), pageStarts };
}

/** 读 PDF：先取页数查上限，再逐页取文字并按页范围分节。 */
export async function extractPdf(data: Uint8Array, fileName: string): Promise<ExtractedSource> {
  const bytes = data.byteLength;
  const document = (await getDocumentProxy(data)) as unknown as PdfDocument;
  const pages = document.numPages;
  checkPdfLimits(bytes, pages);
  const entries = await outlineEntries(document);
  const ranges = buildPageRanges(pages, entries);
  const extracted = await extractText(document as never, { mergePages: false });
  const { text, pageStarts } = joinPages(extracted.text);
  const chars = nonWhitespaceChars(text);
  if (chars < MIN_SOURCE_CHARS) throw new IngestError(scannedFailure());
  return {
    title: fileName,
    text,
    chars,
    sections: sectionsFromPageRanges(pageStarts, text.length, ranges),
    pageStarts,
  };
}

export async function extractPdfFile(path: string): Promise<ExtractedSource> {
  const data = new Uint8Array(await readFile(path));
  return extractPdf(data, basename(path));
}