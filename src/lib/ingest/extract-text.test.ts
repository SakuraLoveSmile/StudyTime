// @vitest-environment node
import { expect, it } from 'vitest';
import { isIngestError } from './errors';
import { cleanPastedText, extractText, titleOfPastedText } from './extract-text';

const body = '这是一段用来测试粘贴正文的示例文字，长度足够超过两百个非空白字符。'.repeat(6);

it('5.7 cleans up newlines and blank line runs', () => {
  expect(cleanPastedText('第一段\r\n\r\n\r\n第二段  \n')).toBe('第一段\n\n第二段');
});

it('5.7 splits pasted text by Markdown headings', () => {
  const source = extractText(`## 第一节\n\n${body}\n\n## 第二节\n\n${body}`);
  expect(source.sections.map((section) => section.title)).toEqual(['第一节', '第二节']);
  expect(source.sections[0]!.start).toBe(0);
  expect(source.sections[1]!.start).toBeGreaterThan(0);
  expect(source.text.slice(source.sections[1]!.start, source.sections[1]!.end)).toContain('第二节');
});

it('5.7 names the only section after the first line when there are no headings', () => {
  const source = extractText(`没有标题的一段很长的正文内容开头\n${body}`);
  expect(titleOfPastedText(source.text)).toBe('没有标题的一段很长的正文');
  expect(source.title).toBe('没有标题的一段很长的正文');
  expect(source.sections).toHaveLength(1);
  expect(source.sections[0]).toMatchObject({ idx: 1, title: '没有标题的一段很长的正文', start: 0, end: source.text.length });
});

it('5.9 rejects pasted text under 200 non-whitespace characters', () => {
  const error = (() => {
    try {
      extractText('太短了');
    } catch (reason) {
      return reason;
    }
  })();
  if (!isIngestError(error)) throw new Error('expected an ingest failure');
  expect(error.failure).toMatchObject({ reason: 'thin', step: 'extract', detailVars: { chars: '3' } });
});