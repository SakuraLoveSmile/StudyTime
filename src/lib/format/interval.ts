import { t } from '@/copy/zh-CN';

export function formatInterval(milliseconds: number): string {
  const minutes = milliseconds / 60_000;
  if (minutes < 60) return t('interval.minutes', { n: Math.max(1, Math.round(minutes)) });
  const hours = minutes / 60;
  if (hours < 24) return t('interval.hours', { n: Math.round(hours) });
  const days = hours / 24;
  if (days < 30) return t('interval.days', { n: Math.round(days) });
  if (days < 365) return t('interval.months', { n: Math.round(days / 30) });
  return t('interval.years', { n: Number((days / 365).toFixed(1)) });
}
