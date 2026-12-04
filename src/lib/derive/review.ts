import { t } from '@/copy/zh-CN';
import { formatInterval } from '@/lib/format/interval';
import { formatInt } from '@/lib/format/number';
import type { ReviewCard, ReviewView } from '@/lib/view/types';
import { whereText } from './lesson';

export type Rating = 1 | 2 | 3 | 4;
export type Intervals = NonNullable<ReviewView['intervals']>;
export const ratings = [1, 2, 3, 4] as const;

export function reviewProgress(index: number, total: number, card: ReviewCard) {
  const completed = index - 1;
  return {
    text: t('review.progress', { index: formatInt(index), total: formatInt(total) }),
    deck: t('review.deck', { deck: card.deck, section: card.section }),
    completed,
    percent: 100 * completed / total,
  };
}

export function reviewSource(card: ReviewCard) {
  return t('review.source', { source: card.sourceTitle, where: whereText(card.where) });
}

export function ratingInterval(rating: Rating, intervals: Intervals) {
  return t('review.rate.interval', { key: rating, interval: formatInterval(intervals[rating - 1]) });
}

export function emptyBody(nextDue: number) {
  const next = nextDue > 0 ? t('review.empty.next', { count: formatInt(nextDue) }) : '';
  return next + t('review.empty.import');
}
