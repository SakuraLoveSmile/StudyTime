import type { ReviewCard, ReviewView } from '@/lib/view/types';
import type { MaxIntervalDays } from '@/lib/settings/schema';
import type { SrsCardFields } from './scheduler';

export interface ReviewStep {
  sessionId: string;
  revision: number;
  cardId: string;
}

export type ReviewSessionSnapshot =
  | {
    phase: 'active';
    step: ReviewStep;
    card: ReviewCard;
    fields: SrsCardFields;
    maxIntervalDays: MaxIntervalDays;
    index: number;
    total: number;
  }
  | { phase: 'done'; done: NonNullable<ReviewView['done']> }
  | { phase: 'empty'; nextDue: number };

/** The entry UI can render immediately, but no provisional question is scoreable. */
export type ReviewPageSnapshot = ReviewSessionSnapshot | {
  phase: 'boot';
  card: ReviewCard;
  fields: SrsCardFields;
  maxIntervalDays: MaxIntervalDays;
  index: 1;
  total: number;
};
