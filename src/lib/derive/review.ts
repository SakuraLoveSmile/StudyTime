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
  if (card.own) {
    const section = card.where.kind === 'section' ? card.where.title : '';
    return t('review.source.own', { source: card.sourceTitle, section });
  }
  return t('review.source', { source: card.sourceTitle, where: whereText(card.where) });
}

export function ratingInterval(rating: Rating, intervals: Intervals) {
  return t('review.rate.interval', { key: rating, interval: formatInterval(intervals[rating - 1]) });
}

export function emptyBody(nextDue: number) {
  const next = nextDue > 0 ? t('review.empty.next', { count: formatInt(nextDue) }) : '';
  return next + t('review.empty.import');
}

export function stepText(
  step: Pick<NonNullable<ReviewView['step']>, 'state' | 'rating'>,
  end: boolean,
): string {
  switch (step.state) {
    case 'rated':
      return t('review.step.rated', { rating: t(`review.rate.${step.rating ?? 1}`) });
    case 'marked':
      return t(end ? 'review.step.markedLast' : 'review.step.marked');
    case 'undone':
      return t('review.step.undone', { rating: t(`review.rate.${step.rating ?? 1}`) });
    case 'refused':
      return t('review.step.refused');
    case 'refused-day':
      return t('review.step.refusedDay');
    case 'undo-failed':
      return t('review.step.undoFailed');
    case 'mark-failed':
      return t('review.step.markFailed');
    case 'mark-stale':
      return t('review.step.markStale');
  }
}

export function saidText(state: NonNullable<NonNullable<ReviewView['markedInitial']>['said']>['state']): string {
  if (state === 'paused') return t('card.paused');
  return t(`marked.said.${state}`);
}

export function markedTitle(count: number): string {
  return t('marked.title', { count: formatInt(count) });
}

export function stepCanUndo(step: NonNullable<ReviewView['step']>): boolean {
  return step.state === 'rated' || step.state === 'marked' || step.state === 'undo-failed' || !!step.last;
}
