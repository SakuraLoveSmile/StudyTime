import { expect, it } from 'vitest';
import { formatInt, formatPercent, formatSize } from './number';
import { formatTodayLine, monthDay } from './date';
import { formatSeconds } from './duration';
import { formatCost } from './money';
import { formatInterval } from './interval';
import { joinMeta } from './join';

it('formats numbers, sizes, durations, cost and composite metadata', () => {
  expect([1284, 999, 0].map(formatInt)).toEqual(['1,284', '999', '0']);
  expect(formatPercent(67.8)).toBe('68%');
  expect([48200, 1500000].map(formatSize)).toEqual(['48.2 KB', '1.5 MB']);
  expect([46.8, 0.8].map(formatSeconds)).toEqual(['46.8s', '0.8s']);
  expect([0.31, 0.004].map(formatCost)).toEqual(['$0.31', '$0.00']);
  expect(joinMeta(['网页', '34 张卡'])).toBe('网页 · 34 张卡');
});

it('formats local calendar dates and weekdays', () => {
  const now = new Date(2026, 11, 3);
  expect(formatTodayLine('2026-12-03')).toBe('12 月 3 日 · 周四');
  expect(monthDay('2026-12-01', now)).toBe('12 月 1 日');
  expect(monthDay('2025-12-01', now)).toBe('2025 年 12 月 1 日');
});

it('formats each review interval at the specified thresholds', () => {
  const day = 86_400_000;
  expect([600000, day, 3 * day, 8 * day, 30000, 5 * day / 24, 45 * day, 365 * day, 400 * day].map(formatInterval))
    .toEqual(['10 分钟', '1 天', '3 天', '8 天', '1 分钟', '5 小时', '2 个月', '1 年', '1.1 年']);
});
