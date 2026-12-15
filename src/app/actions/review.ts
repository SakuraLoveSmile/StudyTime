'use server';

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Rating } from '@/lib/derive/review';
import { getDb } from '@/lib/db/client';
import { getSettings } from '@/lib/db/repo';
import { cards, reviews } from '@/lib/db/schema';
import { applyRating } from '@/lib/srs/scheduler';
import { dueCounts } from '@/lib/srs/stats';

/** SPEC B-19: persist one rating; the typed answer is never part of this call. */
export async function rate(cardId: string, rating: number): Promise<{ dueTomorrow: number }> {
  if (rating !== 1 && rating !== 2 && rating !== 3 && rating !== 4) {
    throw new Error('invalid rating');
  }
  const db = getDb();
  const now = new Date();
  const { dailyNewLimit, maxIntervalDays } = getSettings(db);
  let dueTomorrow = 0;

  db.transaction((tx) => {
    const card = tx.select().from(cards).where(eq(cards.id, cardId)).get();
    if (!card) throw new Error('card not found');
    if (card.status !== 'adopted') throw new Error('card is not adopted');

    const result = applyRating(card, rating as Rating, now, { maxIntervalDays });
    tx.update(cards).set(result.card).where(eq(cards.id, cardId)).run();
    tx.insert(reviews).values({
      id: randomUUID(),
      cardId,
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

    const allCards = tx.select().from(cards).all();
    const allReviews = tx.select({ cardId: reviews.cardId, reviewedAt: reviews.reviewedAt }).from(reviews).all();
    dueTomorrow = dueCounts(allCards, allReviews, now, dailyNewLimit).dueTomorrow;
  });

  return { dueTomorrow };
}