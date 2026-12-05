import { describe, expect, it } from 'vitest';
import { cleanHeadingTitle, splitByHeadings, splitNumberedSections } from './sections';

describe('section title formatting', () => {
  it('5.13 cleans Markdown links, images, emphasis, code and zero-width characters', () => {
    expect(cleanHeadingTitle('[Redis 基础](#redis-基础)')).toBe('Redis 基础');
    expect(cleanHeadingTitle('列表渲染 [\u200b](#list-rendering)')).toBe('列表渲染');
    expect(cleanHeadingTitle('![数据结构图](https://example.com/a.png)')).toBe('数据结构图');
    expect(cleanHeadingTitle('**概要**与 `code`')).toBe('概要与 code');
    expect(cleanHeadingTitle('第3部分 JDK1.6.0\\_45')).toBe('第3部分 JDK1.6.0_45');
    expect(cleanHeadingTitle('<template> 上的 v-for')).toBe('<template> 上的 v-for');
    expect(cleanHeadingTitle('  A\u200b\u200d  B \ufeff ')).toBe('A B');
  });

  it('5.13 applies the cleanup to splitByHeadings titles', () => {
    const text = '导语。\n## [Redis 基础](#redis-基础)\n内容一。\n### **概要**\n内容二。';
    expect(splitByHeadings(text, '文章').map((section) => section.title)).toEqual(['Redis 基础', '概要']);
  });
});

describe('Chinese numbered heading fallback', () => {
  it('splits at numbered headings and drops earlier table-of-contents duplicates', () => {
    const text = [
      '导语。',
      '目录',
      '一、总则',
      '（一）范围',
      '二、实施',
      '一、总则',
      '正文一。',
      '（一）范围',
      '正文二。',
      '二、实施',
      '正文三。',
    ].join('\n');
    const sections = splitNumberedSections(text, '文章');
    expect(sections.map((section) => section.title)).toEqual(['一、总则', '（一）范围', '二、实施']);
    expect(sections[0]!.start).toBe(0);
    expect(text.slice(sections[1]!.start, sections[1]!.end)).toContain('正文二');
  });

  it('recognizes 第 X 章 and 第 X 节 headings', () => {
    const text = '前言\n第一章 总则\n内容一。\n第二章 附则\n内容二。';
    expect(splitNumberedSections(text, '文章').map((section) => section.title)).toEqual([
      '第一章 总则',
      '第二章 附则',
    ]);
  });

  it('requires at least two headings and ignores ordinary prose', () => {
    expect(splitNumberedSections('一、只有一行标题\n正文。', '文章')).toEqual([]);
    const prose = [
      '一、二线城市用户增长明显，这是我们观察到的现象。',
      '（一）是列表标记，不是标题。',
    ].join('\n');
    expect(splitNumberedSections(prose, '文章')).toEqual([]);
  });
});