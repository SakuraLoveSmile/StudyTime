import { expect, it } from 'vitest';
import { fixtureView } from '@/lib/view/fixture';
import { difficultyDots, lessonCrumb, lessonSource, quoteLink, quoteParts, quoteMeta, sourceButtonText, whereText } from './lesson';

const view = fixtureView('lesson-read').lesson!;
const card = view.sections[0].cards[0];
const now = new Date(2026, 11, 3);

it('S-18 S-19 derives lesson origins, badges and source labels', () => {
  expect(lessonCrumb(view)).toBe('资料库 / Redis');
  expect(lessonSource({ ...view, url: 'https://www.example.org/a/?q=x#top' }, now)).toBe('来源 example.org/a · 面试题集 · 12 月 1 日导入');
  expect(lessonSource({ ...view, kind: 'pdf', origin: 'a.pdf' }, now)).toContain('a.pdf');
  expect(lessonSource({ ...view, kind: 'text' }, now)).toContain('粘贴的正文');
  expect(difficultyDots(view.sections[2].cards[0].difficulty)).toBe('●●○');
  expect(sourceButtonText(card, false)).toBe('查看原文 · 第 1 节「Redis 基础」');
  expect(sourceButtonText(card, true)).toBe('收起原文');
  expect(whereText({ kind: 'page', page: 9 })).toBe('第 9 页');
});
it('S-21 limits context to 60 code points and complete sentence boundaries', () => {
  const q = { ...card.quote, before: '甲'.repeat(80) + '。上一句', after: '下一句。' + '乙'.repeat(90) };
  expect(quoteParts({ ...card, quote: q })).toEqual({ verified: true, before: '上一句', text: q.text, after: '下一句。' });
  expect(quoteParts({ ...card, quote: { ...q, before: '🙂'.repeat(80), after: '乙'.repeat(80) } })).toEqual({ verified: true, before: '🙂'.repeat(60), text: q.text, after: '乙'.repeat(60) });
  expect(quoteParts({ ...card, quote: { ...q, verified: false } })).toEqual({ verified: false, before: '', text: q.text, after: '' });
});
it('B-17 links verified quotes, plain web sources and local PDF pages', () => {
  const linkFor = (quote: string) => quoteLink({ ...view, url: 'https://example.org/?a=1#old' }, { ...card, quote: { ...card.quote, text: quote } })!.href;
  expect(linkFor('一'.repeat(16))).toBe('https://example.org/?a=1#:~:text=' + encodeURIComponent('一'.repeat(16)));
  expect(linkFor('🙂'.repeat(8) + '中' + '文'.repeat(8))).toBe('https://example.org/?a=1#:~:text=' + encodeURIComponent('🙂'.repeat(8) + '中' + '文'.repeat(8)));
  const unverified = { ...card, quote: { ...card.quote, verified: false } };
  expect(quoteLink(view, unverified)?.href).toBe(view.url);
  expect(quoteMeta(unverified)).toContain('引用未通过校验');
  expect(quoteLink({ ...view, kind: 'text' }, card)).toBeUndefined();
  expect(quoteLink({ ...view, sourceId: 'a/b', kind: 'pdf' }, { ...card, where: { kind: 'page', page: 2 } })).toEqual({ href: '/files/a%2Fb.pdf#page=2', label: '在 PDF 中打开第 2 页' });
});
