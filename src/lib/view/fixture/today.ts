import type { TodayView } from '../types';
import { data, deckSummary, now, sourceSummary } from './data';

export function todayFixture(state: string): TodayView {
  if (state === 'first-run') {
    return { now, hasSources: false, due: 0, reviewDue: 0, newToday: 0, dueTomorrow: 0,
      streak: 0, heat: Array(112).fill(0), forecast: Array(7).fill(0), decks: [], recent: [] };
  }
  const edge = state === 'today-edge';
  const value = edge ? data.todayEdge : data.today;
  const forecast = value.forecast.map(([, count]) => Number(count));
  return {
    now, hasSources: true, due: value.due, reviewDue: value.reviewCount, newToday: value.newCount,
    dueTomorrow: forecast[1], streak: value.streak,
    heat: Array.from(value.heat, digit => Number(digit) as 0 | 1 | 2 | 3), forecast,
    decks: (edge ? data.todayEdge.decks : data.decks).map(deckSummary), recent: value.recent.map(sourceSummary),
  };
}
