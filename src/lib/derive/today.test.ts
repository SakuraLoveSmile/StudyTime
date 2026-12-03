import { expect, it } from 'vitest';
import { t } from '@/copy/zh-CN';
import { fixtureView } from '@/lib/view/fixture';
import { deckRows, forecastColumns, header, heatCells, recentRows } from './today';

const normal = fixtureView('today').today!;
const edge = fixtureView('today-edge').today!;

it('S-04 derives the review estimate and FD10 header visibility', () => {
  const sub = header(edge)!.subtitle!;
  expect(t(sub.key, sub.vars)).toBe('1,264 张复习 + 20 张新卡 · 预计 642 分钟');
  expect(header(fixtureView('first-run').today!)).toBeNull();
  const none = { ...normal, due: 0, dueTomorrow: 0 };
  expect(header(none)).toEqual({ title: { key: 'review.empty.title' }, showStart: false });
  expect(header({ ...none, dueTomorrow: 2 })?.subtitle).toEqual({ key: 'review.empty.next', vars: { count: '2' } });
});

it('S-05 preserves heat levels in fixture order', () => {
  expect(heatCells(normal)).toEqual(normal.heat);
  expect(heatCells(edge)).toHaveLength(112);
});

it('S-06 derives the seven days, scaled bars, and zero day', () => {
  const columns = forecastColumns(edge);
  expect(columns.reduce((sum, column) => sum + column.value, 0)).toBe(1448);
  expect(columns[0]).toEqual({ value: 1284, day: '今天', height: 64, isToday: true });
  expect(columns[1].height).toBe(5);
  expect(columns[5].height).toBe(4);
  expect(columns[6]).toEqual({ value: 0, day: '周三', height: null, isToday: false });
  expect(forecastColumns({ ...edge, forecast: Array(7).fill(0) }).every(c => c.height === null)).toBe(true);
});

it('S-07 formats deck counts and mastery in creation order', () => {
  expect(deckRows(edge)[0]).toMatchObject({ count: '1,206 张', percent: '掌握 7%', value: 7 });
  expect(deckRows(edge)[3]).toMatchObject({ count: '0 张', percent: '掌握 0%', value: 0 });
});

it('S-08 derives recent metadata, status and destinations for the three newest sources', () => {
  expect(recentRows(edge)[2]).toMatchObject({ meta: '网页 · 页面需要登录', status: '失败' });
  expect(recentRows(normal)[1].href).toContain('/lesson/');
  const old = { ...normal.recent[0], id: 'old', importedOn: '2020-01-01' };
  expect(recentRows({ ...normal, recent: [old, ...normal.recent] })).toEqual(recentRows(normal));
});
