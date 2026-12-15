import { describe, expect, it } from 'vitest';
import {
  applyRating,
  LADDER_DAYS,
  newCardFields,
  previewIntervals,
  RELEARN_MINUTES,
  type SrsCardFields,
} from './scheduler';

const now = new Date(2026, 11, 6, 9, 0, 0);
const DAY = 86_400_000;
const MINUTE = 60_000;

function fields(over: Partial<SrsCardFields> = {}): SrsCardFields {
  return {
    createdAt: now.toISOString(),
    due: new Date(now.getTime() - DAY).toISOString(),
    stability: 0,
    difficultyFsrs: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    lastReview: null,
    ...over,
  };
}

describe('SPEC 5.16 fixed Ebbinghaus ladder', () => {
  it('5.16 previews a new card as 10 minutes / 1 day / 3 days / 8 days', () => {
    expect(previewIntervals(fields(), now)).toEqual([
      RELEARN_MINUTES * MINUTE,
      LADDER_DAYS[1]! * DAY,
      LADDER_DAYS[2]! * DAY,
      LADDER_DAYS[3]! * DAY,
    ]);
  });

  it('5.16 previews 10 minutes, stay, next tier and skip one tier', () => {
    const tier5 = fields({ state: 2, learningSteps: 5, stability: 30, scheduledDays: 30, reps: 4 });
    expect(previewIntervals(tier5, now)).toEqual([
      10 * MINUTE,
      30 * DAY,
      60 * DAY,
      120 * DAY,
    ]);
  });

  it('5.16 keeps a relearning card in the 10-minute tier when staying', () => {
    const relearning = fields({ state: 3, learningSteps: 0, stability: 0, scheduledDays: 0, reps: 3 });
    expect(previewIntervals(relearning, now)).toEqual([10 * MINUTE, 10 * MINUTE, 1 * DAY, 3 * DAY]);
  });

  it('5.16 caps the ladder at 365 days for the next and skip tiers', () => {
    const tier8 = fields({ state: 2, learningSteps: 8, stability: 240, scheduledDays: 240 });
    expect(previewIntervals(tier8, now)).toEqual([10 * MINUTE, 240 * DAY, 365 * DAY, 365 * DAY]);
    const tier9 = fields({ state: 2, learningSteps: 9, stability: 365, scheduledDays: 365 });
    expect(previewIntervals(tier9, now)).toEqual([10 * MINUTE, 365 * DAY, 365 * DAY, 365 * DAY]);
  });

  it('5.16 starts a new card at the 1-day tier and stores tier 0–9', () => {
    const created = newCardFields(now);
    expect(created).toMatchObject({ state: 0, learningSteps: 0, stability: 0, scheduledDays: 0, reps: 0, due: now.toISOString() });

    const again = applyRating(fields(), 1, now);
    expect(again.card).toMatchObject({ state: 1, learningSteps: 0, stability: 0, scheduledDays: 0, reps: 1 });
    expect(new Date(again.card.due).getTime()).toBe(now.getTime() + 10 * MINUTE);

    const hard = applyRating(fields(), 2, now);
    expect(hard.card).toMatchObject({ state: 2, learningSteps: 1, stability: 1, scheduledDays: 1 });
    expect(new Date(hard.card.due).getTime()).toBe(now.getTime() + DAY);

    const good = applyRating(fields(), 3, now);
    expect(good.card).toMatchObject({ state: 2, learningSteps: 2, stability: 3, scheduledDays: 3 });
    expect(new Date(good.card.due).getTime()).toBe(now.getTime() + 3 * DAY);

    const easy = applyRating(fields(), 4, now);
    expect(easy.card).toMatchObject({ state: 2, learningSteps: 3, stability: 8, scheduledDays: 8 });
    expect(new Date(easy.card.due).getTime()).toBe(now.getTime() + 8 * DAY);
  });

  it('5.16 applies the four directions to a review card and returns a review log', () => {
    const tier5 = fields({ state: 2, learningSteps: 5, stability: 30, scheduledDays: 30, reps: 4, lapses: 1 });
    const again = applyRating(tier5, 1, now);
    expect(again.card).toMatchObject({ state: 3, learningSteps: 0, stability: 0, scheduledDays: 0, reps: 5, lapses: 2 });
    expect(again.log).toMatchObject({ rating: 1, state: 3, stability: 0, scheduledDays: 0, difficulty: 5, review: now.toISOString() });
    expect(new Date(again.log.due).getTime()).toBe(now.getTime() + 10 * MINUTE);

    expect(applyRating(tier5, 2, now).card).toMatchObject({ state: 2, learningSteps: 5, stability: 30, scheduledDays: 30 });
    expect(applyRating(tier5, 3, now).card).toMatchObject({ state: 2, learningSteps: 6, stability: 60, scheduledDays: 60 });
    expect(applyRating(tier5, 4, now).card).toMatchObject({ state: 2, learningSteps: 7, stability: 120, scheduledDays: 120 });
    expect(applyRating(tier5, 4, now).log).toMatchObject({ rating: 4, state: 2, stability: 120, scheduledDays: 120 });
  });

  it('5.16 maps old data without a valid ladder index by the nearest stored days', () => {
    const oldReview = fields({ state: 2, learningSteps: 42, stability: null, scheduledDays: 60, reps: 6 });
    expect(previewIntervals(oldReview, now)).toEqual([10 * MINUTE, 60 * DAY, 120 * DAY, 240 * DAY]);
    const oldStability = fields({ state: 2, learningSteps: 99, stability: 7, scheduledDays: null, reps: 2 });
    expect(previewIntervals(oldStability, now)).toEqual([10 * MINUTE, 8 * DAY, 15 * DAY, 30 * DAY]);
    const zeroReview = fields({ state: 2, learningSteps: 0, stability: 30, scheduledDays: 30, reps: 5 });
    expect(previewIntervals(zeroReview, now)).toEqual([10 * MINUTE, 30 * DAY, 60 * DAY, 120 * DAY]);
  });

  it('P1-04 clamps a 365-day card to a 120-day maximum on the next rating', () => {
    const tier9 = fields({ state: 2, learningSteps: 9, stability: 365, scheduledDays: 365, reps: 8 });
    const options = { maxIntervalDays: 120 as const };
    expect(previewIntervals(tier9, now, options)).toEqual([10 * MINUTE, 120 * DAY, 120 * DAY, 120 * DAY]);

    const again = applyRating(tier9, 1, now, options);
    expect(again.card).toMatchObject({ learningSteps: 0, stability: 0, scheduledDays: 0 });
    expect(new Date(again.card.due).getTime()).toBe(now.getTime() + 10 * MINUTE);

    for (const rating of [2, 3, 4] as const) {
      const applied = applyRating(tier9, rating, now, options);
      expect(applied.card).toMatchObject({ learningSteps: 7, stability: 120, scheduledDays: 120 });
      expect(new Date(applied.card.due).getTime()).toBe(now.getTime() + 120 * DAY);
      expect(applied.log).toMatchObject({ scheduledDays: 120, stability: 120 });
    }
    expect(tier9.scheduledDays).toBe(365);
  });
});