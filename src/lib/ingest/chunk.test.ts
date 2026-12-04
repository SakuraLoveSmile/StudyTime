import { expect, it } from 'vitest';
import { MAX_CHUNK_CHARS, chunkSections } from './chunk';
import type { Section } from './sections';

it('5.7 chunks a source by section and keeps the section index', () => {
  const text = '## 一\n\n第一段。\n\n## 二\n\n第二段。';
  const second = text.indexOf('## 二');
  const sections: Section[] = [
    { idx: 1, title: '一', start: 0, end: second },
    { idx: 2, title: '二', start: second, end: text.length },
  ];
  const chunks = chunkSections(text, sections);
  expect(chunks.map((chunk) => [chunk.idx, chunk.sectionIdx])).toEqual([
    [1, 1],
    [2, 2],
  ]);
  expect(chunks[0]!.text).toContain('第一段');
  expect(chunks[1]!.text).toContain('第二段');
});

it('5.7 splits a long section by paragraphs under 6,000 characters', () => {
  const paragraph = '这一段用来占位的正文内容'.repeat(20);
  const text = Array.from({ length: 60 }, () => paragraph).join('\n\n');
  expect(text.length).toBeGreaterThan(MAX_CHUNK_CHARS + 1000);
  const chunks = chunkSections(text, [{ idx: 3, title: '长节', start: 0, end: text.length, pageStart: 3, pageEnd: 6 }]);
  expect(chunks.length).toBeGreaterThan(2);
  for (const chunk of chunks) {
    expect(chunk.text.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
    expect(chunk.sectionIdx).toBe(3);
    expect([chunk.pageStart, chunk.pageEnd]).toEqual([3, 6]);
  }
  expect(chunks.map((chunk) => chunk.text).join('\n\n')).toBe(text);
});

it('5.7 hard-splits a single paragraph longer than 6,000 characters', () => {
  const text = '正'.repeat(MAX_CHUNK_CHARS + 40);
  const chunks = chunkSections(text, [{ idx: 1, title: '整篇', start: 0, end: text.length }]);
  expect(chunks).toHaveLength(2);
  expect(chunks[0]!.text.length).toBe(MAX_CHUNK_CHARS);
  expect(chunks[1]!.text.length).toBe(40);
});

it('5.7 keeps heading-only sections and produces nothing for an empty source', () => {
  const text = '## 一\n\n## 二\n\n正文';
  const sections: Section[] = [
    { idx: 1, title: '一', start: 0, end: text.indexOf('## 二') },
    { idx: 2, title: '二', start: text.indexOf('## 二'), end: text.length },
  ];
  expect(chunkSections(text, sections).map((chunk) => chunk.sectionIdx)).toEqual([1, 2]);
  expect(chunkSections('', [{ idx: 1, title: '空', start: 0, end: 0 }])).toEqual([]);
});