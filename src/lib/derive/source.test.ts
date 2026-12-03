import { expect, it } from 'vitest';
import { t } from '@/copy/zh-CN';
import type { FailReason, SourceSummary } from '@/lib/view/types';
import { libraryMeta, recentMeta, shortReasonKey, sourceHref, statusText } from './source';

const base: SourceSummary = { id: 'id/1', title: '', kind: 'web', status: 'ready', cards: 34, importedOn: '2026-12-01' };
const now = new Date(2026, 11, 3);

it.each([
  [base, '已就绪', '网页 · 34 张卡', '网页 · 34 张卡 · 12 月 1 日', '/lesson/id%2F1'],
  [{ ...base, kind: 'pdf', status: 'running', page: 41, pages: 68, progress: 62 }, '萃取中 62%', 'PDF · 第 41/68 页', 'PDF · 12 月 1 日', '/import?source=id%2F1'],
  [{ ...base, status: 'review', pending: 5 }, '待审 5', '网页 · 34 张卡', '网页 · 34 张卡 · 12 月 1 日', '/import?source=id%2F1'],
  [{ ...base, status: 'failed', reason: 'login' }, '失败', '网页 · 页面需要登录', '网页 · 12 月 1 日', '/import?source=id%2F1'],
] satisfies [SourceSummary, string, string, string, string][])('derives source metadata for %o', (source, status, recent, library, href) => {
  expect(statusText(source)).toBe(status);
  expect(recentMeta(source)).toBe(recent);
  expect(libraryMeta(source, now)).toBe(library);
  expect(sourceHref(source)).toBe(href);
});

it('maps all nine failure reasons to their short copy', () => {
  const reasons: FailReason[] = ['noKey', 'login', 'unreachable', 'tooLarge', 'scanned', 'thin', 'api', 'empty', 'unexpected'];
  expect(reasons.map(reason => t(shortReasonKey(reason)))).toEqual([
    '缺少 API 密钥', '页面需要登录', '网页打不开', 'PDF 太大', '扫描版 PDF', '正文太少', 'API 错误', '没有可出题内容', '意外错误',
  ]);
});
