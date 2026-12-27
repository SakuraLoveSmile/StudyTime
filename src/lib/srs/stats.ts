import { NEW_CARDS_PER_DAY } from './scheduler';

export interface StatsCard {
  id: string;
  status: 'pending' | 'adopted' | 'discarded';
  state: number | null;
  stability: number | null;
  due: string | null;
  reps: number | null;
}

export interface StatsReview {
  cardId: string;
  reviewedAt: string;
}

export interface DueCounts {
  reviewDue: number;
  newToday: number;
  due: number;
  dueTomorrow: number;
}

export function localDayStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function localDayKey(date: Date): string {
  const start = localDayStart(date);
  return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function inRange(due: string | null, start: Date, end: Date): boolean {
  if (!due) return false;
  const value = new Date(due).getTime();
  return value >= start.getTime() && value < end.getTime();
}

function isAdopted(card: StatsCard): boolean {
  return card.status === 'adopted';
}

/** Number of cards whose very first review happened today (OD4). */
export function newCardsFirstRatedToday(reviews: StatsReview[], now: Date): number {
  const today = localDayKey(now);
  const first = new Map<string, number>();
  for (const review of reviews) {
    const value = new Date(review.reviewedAt).getTime();
    const known = first.get(review.cardId);
    if (known === undefined || value < known) first.set(review.cardId, value);
  }
  let count = 0;
  first.forEach((value) => {
    if (localDayKey(new Date(value)) === today) count += 1;
  });
  return count;
}

/** SPEC §5.2: reviewDue + newToday, and §5.15's dueTomorrow. */
export function dueCounts(
  cards: StatsCard[],
  reviews: StatsReview[],
  now: Date = new Date(),
  dailyNewLimit = NEW_CARDS_PER_DAY,
): DueCounts {
  const start = localDayStart(now);
  const end = addDays(start, 1);
  const tomorrowEnd = addDays(start, 2);

  let reviewDue = 0;
  let newAvailable = 0;
  let dueTomorrow = 0;
  for (const card of cards) {
    if (!isAdopted(card)) continue;
    const state = card.state ?? 0;
    if ((state === 1 || state === 2 || state === 3) && inRange(card.due, new Date(0), end)) {
      reviewDue += 1;
    }
    if (state === 0) newAvailable += 1;
    if (inRange(card.due, end, tomorrowEnd)) dueTomorrow += 1;
  }
  const remaining = Math.max(0, dailyNewLimit - newCardsFirstRatedToday(reviews, now));
  const newToday = Math.min(remaining, newAvailable);
  return { reviewDue, newToday, due: reviewDue + newToday, dueTomorrow };
}

/** SPEC §5.5: column 0 is due, columns 1–6 are the next six local days. */
export function forecastCounts(
  cards: StatsCard[],
  reviews: StatsReview[],
  now: Date,
  dailyNewLimit = NEW_CARDS_PER_DAY,
): number[] {
  const start = localDayStart(now);
  const counts = [dueCounts(cards, reviews, now, dailyNewLimit).due];
  for (let offset = 1; offset <= 6; offset += 1) {
    const from = addDays(start, offset);
    const to = addDays(start, offset + 1);
    counts.push(cards.filter((card) =>
      isAdopted(card) && inRange(card.due, from, to)).length);
  }
  return counts;
}

function heatLevel(count: number): 0 | 1 | 2 | 3 {
  if (count === 0) return 0;
  if (count < 10) return 1;
  if (count < 30) return 2;
  return 3;
}

/** SPEC §5.4: streak ending today (or yesterday) and 112 cells ending today. */
export function streakAndHeat(reviews: StatsReview[], now: Date): { streak: number; heat: (0 | 1 | 2 | 3)[] } {
  const perDay = new Map<string, number>();
  for (const review of reviews) {
    const key = localDayKey(new Date(review.reviewedAt));
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  const today = localDayStart(now);
  const heat: (0 | 1 | 2 | 3)[] = [];
  for (let i = 111; i >= 0; i -= 1) {
    heat.push(heatLevel(perDay.get(localDayKey(addDays(today, -i))) ?? 0));
  }

  let cursor = perDay.get(localDayKey(today)) ? 0 : 1;
  let streak = 0;
  for (;;) {
    const count = perDay.get(localDayKey(addDays(today, -cursor))) ?? 0;
    if (count === 0) break;
    streak += 1;
    cursor += 1;
  }
  return { streak, heat };
}

/** SPEC §5.17: level 0 never rated, level 1 learning, level 2 mastered. */
export function masteryLevel(card: StatsCard): 0 | 1 | 2 {
  if (card.status !== 'adopted' || (card.reps ?? 0) === 0) return 0;
  const state = card.state ?? 0;
  if (state === 1 || state === 3) return 1;
  if (state === 2) return (card.stability ?? 0) >= 21 ? 2 : 1;
  return 0;
}

export function masteryPercent(cards: StatsCard[]): number {
  if (cards.length === 0) return 0;
  const mastered = cards.filter((card) => masteryLevel(card) === 2).length;
  return Math.round((100 * mastered) / cards.length);
}

export function levelCounts(cards: StatsCard[]): { mastered: number; learning: number; new: number; total: number } {
  let mastered = 0;
  let learning = 0;
  let fresh = 0;
  for (const card of cards) {
    const level = masteryLevel(card);
    if (level === 2) mastered += 1;
    else if (level === 1) learning += 1;
    else fresh += 1;
  }
  return { mastered, learning, new: fresh, total: cards.length };
}