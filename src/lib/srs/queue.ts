import { NEW_CARDS_PER_DAY } from './scheduler';
import { localDayStart, newCardsFirstRatedToday } from './stats';

export interface QueueCard {
  id: string;
  status: 'pending' | 'adopted' | 'discarded';
  state: number | null;
  due: string | null;
  createdAt: string;
  sourceId: string;
  sourceCreatedAt: string;
  idx: number;
  own?: boolean;
}

export interface QueueReview {
  cardId: string;
  reviewedAt: string;
}

function endOfToday(now: Date): Date {
  const start = localDayStart(now);
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
}

/**
 * SPEC §5.15 / OD5: due reviews oldest first, then new cards in import order
 * up to the remaining daily new-card allowance. Review ratings are not capped.
 */
export function buildReviewQueue(
  cards: QueueCard[],
  reviews: QueueReview[],
  now: Date = new Date(),
  dailyNewLimit = NEW_CARDS_PER_DAY,
): QueueCard[] {
  const end = endOfToday(now);
  const reviewsDue = cards
    .filter((card) => card.status === 'adopted')
    .filter((card) => [1, 2, 3].includes(card.state ?? 0))
    .filter((card) => card.due !== null && new Date(card.due).getTime() < end.getTime())
    .toSorted((a, b) =>
      new Date(a.due!).getTime() - new Date(b.due!).getTime() ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id));

  const remaining = Math.max(0, dailyNewLimit - newCardsFirstRatedToday(reviews, now));
  const fresh = cards.filter((card) => card.status === 'adopted' && (card.state ?? 0) === 0);
  const ownCards = fresh
    .filter((card) => card.own === true)
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const otherCards = fresh
    .filter((card) => card.own !== true)
    .toSorted((a, b) =>
      a.sourceCreatedAt.localeCompare(b.sourceCreatedAt) ||
      a.sourceId.localeCompare(b.sourceId) ||
      a.idx - b.idx ||
      a.id.localeCompare(b.id));
  const newCards = [...ownCards, ...otherCards].slice(0, remaining);

  return [...reviewsDue, ...newCards];
}