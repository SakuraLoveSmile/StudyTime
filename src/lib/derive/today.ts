import { t, zhCN, type CopyKey } from '@/copy/zh-CN';
import { formatInt } from '@/lib/format/number';
import type { TodayView } from '@/lib/view/types';
import { recentMeta, sourceHref, statusText } from './source';

interface Message { key: CopyKey; vars?: Record<string, string> }
interface Header { title: Message; subtitle?: Message; showStart: boolean }

export function header(view: TodayView): Header | null {
  if (!view.hasSources) return null;
  if (view.due === 0) {
    return {
      title: { key: 'review.empty.title' },
      subtitle: view.dueTomorrow > 0
        ? { key: 'review.empty.next', vars: { count: formatInt(view.dueTomorrow) } } : undefined,
      showStart: false,
    };
  }
  return {
    title: { key: 'today.title', vars: { due: formatInt(view.due) } },
    subtitle: { key: 'today.sub', vars: {
      review: formatInt(view.reviewDue), new: formatInt(view.newToday), minutes: formatInt(Math.ceil(view.due / 2)),
    } },
    showStart: true,
  };
}

export function forecastColumns(view: TodayView) {
  const max = Math.max(...view.forecast);
  const weekday = (new Date(view.now).getDay() + 6) % 7;
  return view.forecast.map((value, index) => ({
    value,
    day: index === 0 ? t('today.forecast.today') : zhCN['date.weekdays'][(weekday + index) % 7],
    height: value === 0 ? null : Math.max(4, Math.round(value / max * 64)),
    isToday: index === 0,
  }));
}

export function heatCells(view: TodayView) { return view.heat; }

export function deckRows(view: TodayView) {
  return view.decks.map(deck => ({
    id: deck.id, name: deck.name, value: deck.mastery,
    count: t('today.deck.count', { count: formatInt(deck.cards) }),
    percent: t('today.deck.mastery', { pct: Math.round(deck.mastery) }),
  }));
}

export function recentRows(view: TodayView) {
  const newest = view.recent.toSorted((a, b) => b.importedOn.localeCompare(a.importedOn));
  return newest.slice(0, 3).map(source => ({
    id: source.id, title: source.title, state: source.status, meta: recentMeta(source),
    status: statusText(source), href: sourceHref(source),
  }));
}
