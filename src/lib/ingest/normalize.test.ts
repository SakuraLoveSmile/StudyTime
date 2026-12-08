import { expect, it } from 'vitest';
import { findQuote, normalizeText, nonWhitespaceChars, quoteContext, sourceOrigin, webOrigin } from './normalize';

it('5.10 normalizes width, punctuation, whitespace and case', () => {
  expect(normalizeText('ＲＥＤＩＳ　是　单线程，ＡＯＦ 日志')).toBe('redis 是 单线程,aof 日志');
  expect(normalizeText('  Redis\n\t命令  ')).toBe('redis 命令');
});

it('5.10 verifies a quote that differs only by width, case and whitespace', () => {
  const text = 'Redis 命令执行是单线程的，网络读写和持久化用到了多线程。';
  const match = findQuote(text, 'redis  命令执行是单线程的,网络读写');
  expect(match.verified).toBe(true);
  expect(text.slice(match.start, match.end)).toBe('Redis 命令执行是单线程的，网络读写');
});

it('5.10 verifies a quote against Kangxi radical glyphs extracted from a PDF', () => {
  const text = '这⽰例⽂字只⽤于解析样例。';
  const match = findQuote(text, '这示例文字只用于解析样例');
  expect(match.verified).toBe(true);
  expect(text.slice(match.start, match.end)).toBe('这⽰例⽂字只⽤于解析样例');
});

it('5.10 rejects a quote that is not in the text', () => {
  expect(findQuote('Redis 是单线程的。', '完全没有出现的一句话')).toEqual({ verified: false, start: -1, end: -1 });
  expect(findQuote('Redis 是单线程的。', '   ')).toEqual({ verified: false, start: -1, end: -1 });
});

it('5.13 keeps complete sentences on both sides of the quote', () => {
  const text = '开场白。第一句完整。第二句还没结束，引用在这里，继续到句末。第四句完整。第五句没写完';
  const start = text.indexOf('引用在这里');
  const context = quoteContext(text, start, start + '引用在这里'.length);
  expect(context.before).toBe('第一句完整。第二句还没结束，');
  expect(context.after).toBe('，继续到句末。第四句完整。');
});

it('5.13 keeps a partial sentence when the window has no sentence end', () => {
  const text = '前面没有标点的很长一段话引用后面也没有标点';
  const start = text.indexOf('引用');
  expect(quoteContext(text, start, start + 2)).toEqual({ before: '前面没有标点的很长一段话', after: '后面也没有标点' });
});

it('5.13 stops context at section headings and trims edge list/footnote markers', () => {
  const text = '## 上一节\n旧内容。\n\n## 本节\n远句。近句。引用句。后句。\n\n## 下一节\n新内容。';
  const start = text.indexOf('引用句');
  const quote = '引用句。';
  const context = quoteContext(text, start, start + quote.length, {
    sectionStarts: [0, text.indexOf('## 本节'), text.indexOf('## 下一节')],
  });
  expect(context.before).toBe('近句。');
  expect(context.after).toBe('后句。');
});

it('5.13 hides heading-only after tails and skips pure markers', () => {
  expect(quoteContext('引用句。\n### [除…]\n2.', 0, '引用句。'.length).after).toBe('');
  expect(quoteContext('引用句。 2.', 0, '引用句。'.length).after).toBe('');
  expect(quoteContext('1. 前文。引用句。', 6, 9).before).toBe('前文。');
});

it('5.12 builds the origin for a web page, a PDF and pasted text', () => {
  expect(webOrigin('https://www.example.dev/redis-interview-30/?from=share#top')).toBe('example.dev/redis-interview-30');
  expect(webOrigin('http://example.dev/a/b/')).toBe('example.dev/a/b');
  expect(webOrigin('https://example.dev')).toBe('example.dev');
  expect(sourceOrigin({ kind: 'web', url: 'https://blog.example.dev/redis-interview-30/' })).toBe('blog.example.dev/redis-interview-30');
  expect(sourceOrigin({ kind: 'pdf', fileName: '深入理解 JVM 第 3 章.pdf' })).toBe('深入理解 JVM 第 3 章.pdf');
  expect(sourceOrigin({ kind: 'text' })).toBe('粘贴的正文');
});

it('5.7 counts non-whitespace characters', () => {
  expect(nonWhitespaceChars(' 一 二\n三\t四 ')).toBe(4);
  expect(nonWhitespaceChars('')).toBe(0);
});