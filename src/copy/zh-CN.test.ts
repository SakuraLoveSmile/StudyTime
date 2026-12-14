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
  const p3 = {
    'action.manage': '管理',
    'action.cancel': '取消',
    'action.delete': '删除',
    'action.save': '保存',
    'action.move': '移动',
    'card.menu.label': '卡片管理',
    'card.pause': '暂停卡片',
    'card.resume': '恢复卡片',
    'card.delete': '删除卡片',
    'card.paused': '已暂停',
    'card.delete.title': '删除卡片',
    'card.delete.warning': '卡片会从课程页、复习队列与统计中移除；复习记录保留但不再显示。不可撤销。',
    'card.delete.failed': '删除失败，请重试',
    'card.pause.failed': '暂停失败，请重试',
    'card.resume.failed': '恢复失败，请重试',
    'source.menu.label': '来源管理',
    'source.move': '移动到主题',
    'source.rename': '重命名主题',
    'source.delete': '删除来源',
    'source.delete.title': '删除来源',
    'source.delete.warning': '来源、它的 {{cards}} 张卡片与全部复习记录将永久删除；不可撤销。',
    'source.delete.theme': '删除后「{{deck}}」主题将没有来源：资料库不再显示，今日的主题掌握度仍显示 0 张。',
    'source.delete.failed': '删除来源失败，请重试',
    'deck.rename.title': '重命名主题',
    'deck.rename.label': '主题名称',
    'deck.rename.hint': '重命名会应用到该主题的全部来源。',
    'deck.rename.conflict': '已经有同名主题',
    'deck.rename.failed': '重命名失败，请重试',
    'confirm.keys': 'Esc 关闭',
    'rename.keys': 'Esc 关闭 · ⌘ Enter 保存',
    'source.move.title': '移动到主题',
    'source.move.label': '目标主题',
    'source.move.hint': '来源会按导入时间排进目标主题。',
    'source.move.source': '来源：{{title}} · 当前主题：{{deck}}',
    'source.move.failed': '移动失败，请重试',
  };
  expect({ ...zhCN, 'date.weekdays': zhCN['date.weekdays'].join(',') }).toEqual({ ...expected, ...p1, ...p2, ...p3 });
});

it('substitutes every named variable and rejects a missing variable', () => {
  expect(t('today.sub', { review: 18, new: 5, minutes: 12 })).toBe('18 张复习 + 5 张新卡 · 预计 12 分钟');
  expect(() => t('today.title')).toThrow('Missing due');
});
