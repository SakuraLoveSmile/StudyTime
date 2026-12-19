import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Rating } from '@/lib/derive/review';
import type { Db } from '@/lib/db/client';
import { cards, reviews, type Card } from '@/lib/db/schema';
import { applyRating } from './scheduler';
import type { MaxIntervalDays } from '@/lib/settings/schema';

export function requireRating(rating: number): Rating {
  if (rating !== 1 && rating !== 2 && rating !== 3 && rating !== 4) throw new Error('invalid rating');
  return rating;
}

export function isReviewable(card: Card | undefined): card is Card {
  return !!card && card.status === 'adopted' && card.pausedAt === null && card.deletedAt === null;
}

/** SPEC B-19: schedule and log one rated card inside the caller's DB transaction. */
export function persistRating(db: Db, card: Card, rating: Rating, now: Date, maxIntervalDays: MaxIntervalDays): void {
  const result = applyRating(card, rating, now, { maxIntervalDays });
  db.update(cards).set(result.card).where(eq(cards.id, card.id)).run();
  db.insert(reviews).values({
    id: randomUUID(),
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
}
