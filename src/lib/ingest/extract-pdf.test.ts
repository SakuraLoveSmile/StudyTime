// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { isIngestError } from './errors';
import {
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  buildPageRanges,
  checkPdfLimits,
  extractPdfFile,
  outlineEntries,
  type PdfDocument,
} from './extract-pdf';
import { findQuote } from './normalize';
import { pageOfOffset } from './sections';

function failureOf(error: unknown) {
  if (!isIngestError(error)) throw error;
  return error.failure;
}

it('5.7 extracts the text layer and the bookmark sections of a text PDF', async () => {
  const source = await extractPdfFile('test/fixtures/ingest/text.pdf');
  expect(source.title).toBe('text.pdf');
  expect(source.chars).toBeGreaterThan(600);
  expect(source.sections).toHaveLength(1);
  expect(source.sections[0]).toMatchObject({ idx: 1, pageStart: 1, pageEnd: 2 });
  expect(source.sections[0]!.title).toContain('第三章');
  expect(source.text).toContain('缓存穿透');
  expect(source.pageStarts).toHaveLength(2);
});

it('5.10 verifies a quote against the normalized PDF text', async () => {
  const source = await extractPdfFile('test/fixtures/ingest/text.pdf');
  const quote = '缓存穿透指的是查询一个数据库里也不存在的数据';
  const match = findQuote(source.text, quote);
  expect(match.verified).toBe(true);
  expect(source.text.slice(match.start, match.end)).toContain('缓存穿透');
});

it('5.9 treats a scanned PDF as scanned', async () => {
  const error = await extractPdfFile('test/fixtures/ingest/scanned.pdf').catch((reason: unknown) => reason);
  expect(failureOf(error)).toMatchObject({
    reason: 'scanned',
    step: 'extract',
    detailKey: 'import.log.err.scanned',
    shortReasonKey: 'source.reason.scanned',
  });
});

it('5.9 rejects a PDF over 300 pages or 30 MB as too large', () => {
  expect(MAX_PDF_PAGES).toBe(300);
  expect(MAX_PDF_BYTES).toBe(30 * 1024 * 1024);
  expect(() => checkPdfLimits(1024, 301)).toThrow();
  expect(() => checkPdfLimits(MAX_PDF_BYTES + 1, 3)).toThrow();
  const error = (() => {
    try {
      checkPdfLimits(MAX_PDF_BYTES + 1, 68);
    } catch (reason) {
      return reason;
    }
  })();
  expect(failureOf(error)).toMatchObject({
    reason: 'tooLarge',
    step: 'read',
    detailKey: 'import.log.err.tooLarge',
    detailVars: { pages: '68', mb: '31.5' },
    shortReasonKey: 'source.reason.tooLarge',
  });
  expect(() => checkPdfLimits(1024, 300)).not.toThrow();
});

it('5.7 falls back to ten-page sections when the PDF has no bookmarks', () => {
  expect(buildPageRanges(24, null).map((range) => [range.title, range.pageStart, range.pageEnd])).toEqual([
    ['第 1–10 页', 1, 10],
    ['第 11–20 页', 11, 20],
    ['第 21–24 页', 21, 24],
  ]);
  expect(buildPageRanges(0, null)).toEqual([]);
});

it('5.13 turns bookmark entries into page ranges', () => {
  const ranges = buildPageRanges(20, [
    { title: '第三章', page: 1 },
    { title: '3.2 缓存击穿', page: 6 },
    { title: '附录', page: 11 },
  ]);
  expect(ranges).toEqual([
    { title: '第三章', pageStart: 1, pageEnd: 5 },
    { title: '3.2 缓存击穿', pageStart: 6, pageEnd: 10 },
    { title: '附录', pageStart: 11, pageEnd: 20 },
  ]);
});

it('5.13 reads top-level bookmark titles and pages from the document proxy', async () => {
  const document: PdfDocument = {
    numPages: 12,
    getOutline: async () => [
      { title: '第一章', dest: [{ num: 1, gen: 0 }, { name: 'XYZ' }, 0, 0, 0] },
      { title: '第二章', dest: 'chapter-2' },
      { title: '   ', dest: [2] },
    ],
    getDestination: async (id: string) => (id === 'chapter-2' ? [3] : null),
    getPageIndex: async () => 0,
  };
  expect(await outlineEntries(document)).toEqual([
    { title: '第一章', page: 1 },
    { title: '第二章', page: 4 },
  ]);
  const withoutOutline: PdfDocument = { ...document, getOutline: async () => null };
  expect(await outlineEntries(withoutOutline)).toBeNull();
  const broken: PdfDocument = {
    ...document,
    getOutline: async () => {
      throw new Error('broken');
    },
  };
  expect(await outlineEntries(broken)).toBeNull();
});

it('5.13 finds the page that holds a character offset', async () => {
  const source = await extractPdfFile('test/fixtures/ingest/text.pdf');
  const pageStarts = source.pageStarts!;
  expect(pageOfOffset(pageStarts, 0)).toBe(1);
  expect(pageOfOffset(pageStarts, pageStarts[1]! - 1)).toBe(1);
  expect(pageOfOffset(pageStarts, pageStarts[1]!)).toBe(2);
  expect(pageOfOffset(pageStarts, source.text.length)).toBe(2);
  expect(pageOfOffset([], 5)).toBe(1);
});

it('5.7 keeps a page offset for every page of the joined text', async () => {
  const source = await extractPdfFile('test/fixtures/ingest/text.pdf');
  const bytes = readFileSync('test/fixtures/ingest/text.pdf').byteLength;
  expect(bytes).toBeLessThan(MAX_PDF_BYTES);
  expect(source.sections[0]!.start).toBe(0);
  expect(source.sections[0]!.end).toBe(source.text.length);
});