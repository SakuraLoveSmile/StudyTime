import { t, zhCN } from '@/copy/zh-CN';

function localDate(value: Date | string): Date {
  if (value instanceof Date) return value;
  return new Date(value.length === 10 ? value + 'T00:00:00' : value);
}

export function formatTodayLine(value: Date | string): string {
  const date = localDate(value);
  return t('today.date', {
    month: date.getMonth() + 1,
    day: date.getDate(),
    weekday: zhCN['date.weekdays'][(date.getDay() + 6) % 7],
  });
}

export function monthDay(value: Date | string, now = new Date()): string {
  const date = localDate(value);
  const year = date.getFullYear();
  return t(year === now.getFullYear() ? 'date.monthDay' : 'date.yearMonthDay', {
    year, month: date.getMonth() + 1, day: date.getDate(),
  });
}
