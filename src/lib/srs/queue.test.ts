import { describe, expect, it } from 'vitest';
import { buildReviewQueue, type QueueCard, type QueueReview } from './queue';

const now = new Date(2026, 11, 5, 9, 0, 0);
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).toISOString();

function card(over: Partial<QueueCard> & { id: string }): QueueCard {
  return {
    status: 'adopted',
    state: 2,
    due: at(5, 8),
    createdAt: at(1),
    sourceId: 'source',
    sourceCreatedAt: at(1),
    idx: 1,
    ...over,
  };
}

function review(cardId: string, day: number): QueueReview {
  return { cardId, reviewedAt: at(day) };
}

describe('SPEC 5.15 / OD5 review queue', () => {
  it('5.15 orders due reviews oldest first, then new cards in import order', () => {
    const cards = [
      card({ id: 'review-late', due: at(5, 8) }),
      card({ id: 'review-early', due: at(4, 8) }),
      card({ id: 'new-old-source', state: 0, due: at(5, 8), sourceId: 'old', sourceCreatedAt: at(1), idx: 2 }),
      card({ id: 'new-new-source', state: 0, due: at(5, 8), sourceId: 'new', sourceCreatedAt: at(3), idx: 1 }),
      card({ id: 'tomorrow', due: at(6, 1) }),
      card({ id: 'pending', status: 'pending', state: null, due: at(5, 8) }),
    ];
    expect(buildReviewQueue(cards, [], now).map((entry) => entry.id)).toEqual([
      'review-early',
      'review-late',
      'new-old-source',
      'new-new-source',
    ]);
  });

  it('5.2 caps new cards at 20 minus cards first rated today', () => {
    const cards = Array.from({ length: 25 }, (_, i) =>
      card({ id: `new-${i}`, state: 0, due: at(5, 8), sourceCreatedAt: at(1), idx: i }));
    const reviews = Array.from({ length: 18 }, (_, i) => review(`new-${i}`, 5));
    expect(buildReviewQueue(cards, reviews, now)).toHaveLength(2);
  });

  it('OD5 does not cap due reviews', () => {
    const cards = Array.from({ length: 30 }, (_, i) =>
      card({ id: `review-${i}`, due: at(4, i % 24) }));
    expect(buildReviewQueue(cards, [], now)).toHaveLength(30);
  });

  it('5.15 does not duplicate a rating-1 card on the server queue', () => {
    const cards = [card({ id: 'again', due: at(4, 8) })];
    expect(buildReviewQueue(cards, [], now).map((entry) => entry.id)).toEqual(['again']);
  });

  it('P1-04 caps new cards by the injected dailyNewLimit', () => {
    const cards = Array.from({ length: 35 }, (_, i) =>
      card({ id: `new-${i}`, state: 0, due: at(5, 8), sourceCreatedAt: at(1), idx: i }));
    expect(buildReviewQueue(cards, [], now)).toHaveLength(20);
    expect(buildReviewQueue(cards, [], now, 30)).toHaveLength(30);
    const reviews = [review('new-0', 5), review('new-1', 5)];
    expect(buildReviewQueue(cards, reviews, now, 30)).toHaveLength(28);
  });
});