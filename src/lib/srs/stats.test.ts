import { describe, expect, it } from 'vitest';
import {
  dueCounts,
  forecastCounts,
  localDayStart,
  masteryLevel,
  masteryPercent,
  streakAndHeat,
  type StatsCard,
  type StatsReview,
} from './stats';

const now = new Date(2026, 11, 5, 9, 0, 0);
const iso = (date: Date) => date.toISOString();
const at = (day: number, hour = 9, minute = 0) => iso(new Date(2026, 11, day, hour, minute));

function card(over: Partial<StatsCard> = {}): StatsCard {
  return { id: 'card', status: 'adopted', state: 2, stability: 30, due: at(5, 8), reps: 3, ...over };
}

function review(cardId: string, day: number, hour = 9): StatsReview {
  return { cardId, reviewedAt: at(day, hour) };
}

describe('SPEC 5.2 due and new counts', () => {
  it('5.2 counts review cards due before the end of today and new cards up to the daily limit', () => {
    const cards = [
      card({ id: 'review', state: 2, due: at(5, 8) }),
      card({ id: 'learning', state: 1, due: at(5, 23, 59) }),
      card({ id: 'tomorrow', state: 2, due: at(6, 0, 0) }),
      card({ id: 'pending', status: 'pending', state: null, stability: null, due: at(5, 8), reps: 0 }),
      card({ id: 'new1', state: 0, stability: 0, due: now.toISOString(), reps: 0 }),
      card({ id: 'new2', state: null, stability: null, due: null, reps: 0 }),
    ];
    expect(dueCounts(cards, [], now)).toEqual({ reviewDue: 2, newToday: 2, due: 4, dueTomorrow: 1 });
  });

  it('5.2 subtracts cards first rated today from the 20-new-card limit', () => {
    const cards = Array.from({ length: 25 }, (_, i) =>
      card({ id: `new-${i}`, state: 0, stability: 0, due: now.toISOString(), reps: 0 }));
    const reviews = Array.from({ length: 18 }, (_, i) => review(`new-${i}`, 5));
    expect(dueCounts(cards, reviews, now).newToday).toBe(2);
  });

  it('5.2 treats midnight as the local day boundary', () => {
    const before = new Date(2026, 11, 5, 23, 59, 59);
    const after = new Date(2026, 11, 6, 0, 0, 0);
    expect(dueCounts([card({ due: iso(before), state: 2 })], [], now).reviewDue).toBe(1);
    expect(dueCounts([card({ due: iso(after), state: 2 })], [], now).reviewDue).toBe(0);
    expect(localDayStart(now).getHours()).toBe(0);
  });

  it('P1-04 applies a custom dailyNewLimit and keeps the default when omitted', () => {
    const cards = [
      ...Array.from({ length: 30 }, (_, i) =>
        card({ id: `new-${i}`, state: 0, stability: 0, due: now.toISOString(), reps: 0 })),
      card({ id: 'review', state: 2, due: at(5, 8) }),
    ];
    expect(dueCounts(cards, [], now)).toMatchObject({ reviewDue: 1, newToday: 20, due: 21 });
    expect(dueCounts(cards, [], now, 30)).toMatchObject({ reviewDue: 1, newToday: 30, due: 31 });
    expect(dueCounts(cards, [], now, 30).newToday).toBe(30);
    const reviews = [review('new-0', 5), review('new-1', 5)];
    expect(dueCounts(cards, reviews, now, 30).newToday).toBe(28);
  });
});

describe('SPEC 5.4 streak and heatmap', () => {
  it('5.4 counts consecutive rated days ending today', () => {
    const reviews = [
      review('a', 5), review('b', 5), review('a', 4), review('a', 3), review('a', 1),
    ];
    const { streak, heat } = streakAndHeat(reviews, now);
    expect(streak).toBe(3);
    expect(heat).toHaveLength(112);
    expect(heat.at(-1)).toBe(1);
    expect(heat.at(-2)).toBe(1);
    expect(heat.at(-3)).toBe(1);
    expect(heat.at(-4)).toBe(0);
  });

  it('5.4 ends the streak yesterday when today has no rating', () => {
    const reviews = [review('a', 4), review('a', 3)];
    expect(streakAndHeat(reviews, now).streak).toBe(2);
  });

  it('5.4 grades a day by its rating count: 1–9, 10–29, 30+', () => {
    const reviews: StatsReview[] = [];
    for (let i = 0; i < 35; i += 1) reviews.push(review(`x${i}`, 5));
    for (let i = 0; i < 12; i += 1) reviews.push(review(`y${i}`, 4));
    for (let i = 0; i < 5; i += 1) reviews.push(review(`z${i}`, 3));
    const { heat } = streakAndHeat(reviews, now);
    expect(heat.at(-1)).toBe(3);
    expect(heat.at(-2)).toBe(2);
    expect(heat.at(-3)).toBe(1);
  });
});

describe('SPEC 5.5 forecast', () => {
  it('5.5 puts due in column 0 and the next six local days after it', () => {
    const cards = [
      card({ id: 'today', state: 2, due: at(5, 8) }),
      card({ id: 'd1', state: 2, due: at(6, 1) }),
      card({ id: 'd2a', state: 1, due: at(7, 12) }),
      card({ id: 'd2b', state: 2, due: at(7, 23) }),
      card({ id: 'd7', state: 2, due: at(12, 12) }),
      card({ id: 'pending', status: 'pending', due: at(6, 9) }),
    ];
    expect(forecastCounts(cards, [], now)).toEqual([1, 1, 2, 0, 0, 0, 0]);
  });

  it('5.5 counts new cards in today and ignores cards outside the seven days', () => {
    const cards = [
      card({ id: 'new', state: 0, due: now.toISOString(), reps: 0, stability: 0 }),
      card({ id: 'far', state: 2, due: at(20, 9) }),
    ];
    expect(forecastCounts(cards, [], now)).toEqual([1, 0, 0, 0, 0, 0, 0]);
  });
});

describe('SPEC 5.17 mastery', () => {
  it('5.17 uses stability 21 days as the mastered boundary', () => {
    expect(masteryLevel(card({ state: 2, stability: 21 }))).toBe(2);
    expect(masteryLevel(card({ state: 2, stability: 20.999 }))).toBe(1);
    expect(masteryLevel(card({ state: 1, stability: 100 }))).toBe(1);
    expect(masteryLevel(card({ state: 3, stability: 100 }))).toBe(1);
    expect(masteryLevel(card({ state: 0, stability: 0, reps: 0 }))).toBe(0);
    expect(masteryLevel(card({ status: 'pending', state: null, stability: null, reps: 0 }))).toBe(0);
  });

  it('5.17 rounds the level-2 share and returns 0 for zero cards', () => {
    const cards = [
      card({ id: 'a', state: 2, stability: 30 }),
      card({ id: 'b', state: 2, stability: 21 }),
      card({ id: 'c', state: 1, stability: 3 }),
    ];
    expect(masteryPercent(cards)).toBe(67);
    expect(masteryPercent([])).toBe(0);
  });
});