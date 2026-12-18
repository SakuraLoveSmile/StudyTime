import { expect, it } from 'vitest';
import { fixtureView } from '@/lib/view/fixture';
import { cleanQuoteText, difficultyDots, lessonCrumb, lessonSource, pdfLocation, quoteLink, quoteParts, quoteMeta, safePreviewTitle, sourceButtonText, whereText } from './lesson';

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
  expect(sourceButtonText(card, false, true)).toBe('查看原文');
  expect(pdfLocation({ ...card, pdfPageLocation: { kind: 'unknown' } })).toEqual({ kind: 'unknown' });
  expect(pdfLocation(card)).toEqual({ kind: 'unknown' });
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
  expect(quoteLink({ ...view, sourceId: 'a/b', kind: 'pdf' }, { ...card, where: { kind: 'page', page: 2 } })).toBeUndefined();
});
it('S-21 renders source quotes as plain text and hides heading-only after', () => {
  const bad = {
    ...card.quote,
    text: 'png）**Redis** 是 [内存数据库](https://example.com/a.png)，支持持久化。',
    before: '![图](https://example.com/b.png）**更早句**。**上一句**',
    after: '### [除…]\n2.',
    verified: true,
  };
  expect(quoteParts({ ...card, quote: bad })).toEqual({
    verified: true,
    before: '上一句',
    text: 'Redis 是 内存数据库，支持持久化。',
    after: '',
  });
});
it('S-21 trims edge list/footnote markers and cleans heading/emphasis markers', () => {
  expect(cleanQuoteText('上一句。 2.')).toBe('上一句。');
  expect(cleanQuoteText('1. **下一句**。')).toBe('下一句。');
  expect(cleanQuoteText('### 小标题')).toBe('小标题');
});
it('S-21 removes block quotes, code fences, underscores and duplicate section titles', () => {
  expect(cleanQuoteText('>>ANDROID_ 平台', '编译平台调整')).toBe('ANDROID_ 平台');
  expect(cleanQuoteText('编译平台调整编译平台调整：编辑 _build_config.yml 的 ANDROID_ 配置', '编译平台调整'))
    .toBe('编辑 _build_config.yml 的 ANDROID_ 配置');
  expect(cleanQuoteText('```bash\n# Windows x86_64\nflutter build --release\n```'))
    .toBe('Windows x86_64 flutter build --release');
  expect(cleanQuoteText('_强调_ 和 __重点__，保留 _build_config.yml 与 ANDROID_'))
    .toBe('强调 和 重点，保留 _build_config.yml 与 ANDROID_');
  expect(cleanQuoteText('\\*字面星号\\* 和 _强调_')).toBe('*字面星号* 和 强调');
});


it('P1-08 safePreviewTitle picks only safe trimmed lesson titles (SPEC §5.1, B-07)', () => {
  expect(safePreviewTitle('  深入理解 JVM 第 3 章.pdf  ')).toBe('深入理解 JVM 第 3 章.pdf');
  expect(safePreviewTitle('')).toBe('PDF 预览');
  expect(safePreviewTitle('   ')).toBe('PDF 预览');
  expect(safePreviewTitle('59dd2586-2d71-48e6-9355-d8cd017e2777.pdf')).toBe('PDF 预览');
  expect(safePreviewTitle('59DD2586-2D71-48E6-9355-D8CD017E2777')).toBe('PDF 预览');
  expect(safePreviewTitle('notes/secret.pdf')).toBe('PDF 预览');
  expect(safePreviewTitle('notes\\secret.pdf')).toBe('PDF 预览');
  expect(safePreviewTitle('bad\u0000name')).toBe('PDF 预览');
  expect(safePreviewTitle('bad\u202Ename')).toBe('PDF 预览');
  expect(safePreviewTitle('a &amp; b')).toBe('a &amp; b');
  expect(safePreviewTitle('<b>标题</b>')).toBe('PDF 预览');
});
