import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { t, zhCN } from './zh-CN';

it('matches every copy key and literal space in SPEC §6.1', () => {
  const table = readFileSync('docs/design/mvp/2026-12-03/SPEC.md', 'utf8').split('### 6.1 Keys')[1].split('## 7.')[0];
  const expected = Object.fromEntries([...table.matchAll(/^\| `([^`]+)` \| `([^`]+)`/gm)].map(([, k, v]) => [k, v]));
  const p1 = {
    'import.drafts.edit.title': '编辑草稿',
    'import.drafts.edit.q': '题目',
    'import.drafts.edit.one': '一句话答案',
    'import.drafts.edit.pts': '要点（每行一条）',
    'import.drafts.edit.deep': '深挖',
    'import.drafts.edit.quote': '原文引用',
    'import.drafts.edit.quote.ok': '引用已校验',
    'import.drafts.edit.quote.changed': '引用已修改，将重新校验',
    'import.drafts.edit.quote.missing': '引用未通过：原文中找不到这段引用，保存后会排到最前，默认不勾选',
    'import.drafts.edit.keys': 'Esc 关闭 · ⌘ Enter 保存',
    'import.drafts.edit.cancel': '取消',
    'import.drafts.edit.save': '保存',
    'import.drafts.edit.saveFailed': '保存失败，请重试',
  };
  const p2 = {
    'followup.generating': '生成中…',
    'followup.added': '已加入待审区',
    'followup.generated': '已生成',
    'followup.failed': '生成失败：{{reason}} · 重试',
    'followup.reason.network': '网络错误',
    'import.step.followup': '萃取单题',
    'import.log.followup': '1 张（追问）',
    'import.drafts.followup': '追问',
  };
  expect({ ...zhCN, 'date.weekdays': zhCN['date.weekdays'].join(',') }).toEqual({ ...expected, ...p1, ...p2 });
});

it('substitutes every named variable and rejects a missing variable', () => {
  expect(t('today.sub', { review: 18, new: 5, minutes: 12 })).toBe('18 张复习 + 5 张新卡 · 预计 12 分钟');
  expect(() => t('today.title')).toThrow('Missing due');
});
