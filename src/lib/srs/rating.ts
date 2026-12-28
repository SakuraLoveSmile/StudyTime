import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Rating } from '@/lib/derive/review';
import type { Db } from '@/lib/db/client';
import { cards, reviews, type Card } from '@/lib/db/schema';
import { applyRating } from './scheduler';
import type { MaxIntervalDays } from '@/lib/settings/schema';
import type { ScheduleBefore, StoredStep } from './review-session-types';

export function requireRating(rating: number): Rating {
  if (rating !== 1 && rating !== 2 && rating !== 3 && rating !== 4) throw new Error('invalid rating');
  return rating;
}

/** IF-02: one function decides whether a card is asked; the three marks are null. */
export function inSchedule(card: Pick<Card, 'pausedAt' | 'deletedAt' | 'markedAt'>): boolean {
  return card.pausedAt === null && card.deletedAt === null && card.markedAt === null;
}

export function isReviewable(card: Card | null | undefined): card is Card {
  return !!card && card.status === 'adopted' && inSchedule(card);
}

/** The nine fields a rating writes, as they are before the write. */
export function scheduleBefore(card: Card): ScheduleBefore {
  return {
    due: card.due,
    stability: card.stability,
    difficultyFsrs: card.difficultyFsrs,
    scheduledDays: card.scheduledDays,
    learningSteps: card.learningSteps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    lastReview: card.lastReview,
  };
}

/** SPEC B-19: schedule and log one rated card inside the caller's DB transaction. Returns the review ID. */
export function persistRating(db: Db, card: Card, rating: Rating, now: Date, maxIntervalDays: MaxIntervalDays): string {
  const result = applyRating(card, rating, now, { maxIntervalDays });
  const id = randomUUID();
  db.update(cards).set(result.card).where(eq(cards.id, card.id)).run();
  db.insert(reviews).values({
    id,
    cardId: card.id,
    rating,
    reviewedAt: now.toISOString(),
    state: result.log.state,
    due: result.log.due,
    stability: result.log.stability,
    difficulty: result.log.difficulty,
    elapsedDays: null,
    lastElapsedDays: null,
    scheduledDays: result.log.scheduledDays,
    review: result.log.review,
  }).run();
  return id;
}

/** IF-04: put the nine fields back, nulls included, and delete the review row of this step. */
export function restoreRating(db: Db, step: Extract<StoredStep, { kind: 'rated' }>): void {
  db.update(cards).set(step.before).where(eq(cards.id, step.cardId)).run();
  db.delete(reviews).where(eq(reviews.id, step.id)).run();
}
