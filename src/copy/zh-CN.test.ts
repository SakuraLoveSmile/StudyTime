import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { t, zhCN } from './zh-CN';

it('matches every copy key and literal space in SPEC §6.1', () => {
  const table = readFileSync('docs/design/mvp/2026-12-03/SPEC.md', 'utf8').split('### 6.1 Keys')[1].split('## 7.')[0];
  const expected = Object.fromEntries([...table.matchAll(/^\| `([^`]+)` \| `([^`]+)`/gm)].map(([, k, v]) => [k, v]));
  expect({ ...zhCN, 'date.weekdays': zhCN['date.weekdays'].join(',') }).toEqual(expected);
});

it('substitutes every named variable and rejects a missing variable', () => {
  expect(t('today.sub', { review: 18, new: 5, minutes: 12 })).toBe('18 张复习 + 5 张新卡 · 预计 12 分钟');
  expect(() => t('today.title')).toThrow('Missing due');
});
