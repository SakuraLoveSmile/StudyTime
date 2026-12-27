import type { Rating } from '@/lib/derive/review';
import { tierForMaxInterval, type MaxIntervalDays } from '@/lib/settings/schema';

/** OD4：每日新卡上限 20；调度用固定艾宾浩斯阶梯。 */
export const NEW_CARDS_PER_DAY = 20;
export const RELEARN_MINUTES = 10;
/** 档位 0 是 10 分钟重学档；1–9 是天数档。 */
export const LADDER_DAYS = [0, 1, 3, 8, 15, 30, 60, 120, 240, 365] as const;
export const MAX_TIER = 9;
export const NEW_CARD_TIER = 1;
export const LADDER_DIFFICULTY = 5;

const MINUTE = 60_000;
const DAY = 86_400_000;

export interface SrsCardFields {
  createdAt: string;
  due: string | null;
  stability: number | null;
  difficultyFsrs: number | null;
  elapsedDays: number | null;
  scheduledDays: number | null;
  learningSteps: number | null;
  reps: number | null;
  lapses: number | null;
  state: number | null;
  lastReview: string | null;
}

export interface PersistedCardFields {
  due: string;
  stability: number;
  difficultyFsrs: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  state: number;
  lastReview: string | null;
}

export interface CompletedReviewLog {
  rating: Rating;
  state: number;
  due: string;
  stability: number;
  difficulty: number;
  scheduledDays: number;
  review: string;
}

function tierMs(tier: number): number {
  return tier === 0 ? RELEARN_MINUTES * MINUTE : LADDER_DAYS[tier]! * DAY;
}

function nearestTier(value: number): number {
  let best = 1;
  let distance = Math.abs(LADDER_DAYS[1]! - value);
  for (let tier = 2; tier <= MAX_TIER; tier += 1) {
    const next = Math.abs(LADDER_DAYS[tier]! - value);
    if (next < distance) {
      best = tier;
      distance = next;
    }
  }
  return best;
}

/**
 * Ladder index from learningSteps; old data without a valid index, and Review
 * rows whose zero index predates this model, fall back to the nearest stored
 * day count. New cards are previewed at the 1-day tier.
 */
export function resolveTier(fields: SrsCardFields): number {
  if ((fields.state ?? 0) === 0) return NEW_CARD_TIER;
  const steps = fields.learningSteps;
  const valid = typeof steps === 'number' && Number.isInteger(steps) && steps >= 0 && steps <= MAX_TIER;
  if (valid && !(fields.state === 2 && steps === 0)) return steps;
  if (fields.state === 2 && steps === 0) {
    const days = fields.scheduledDays ?? 0;
    const stability = fields.stability ?? 0;
    if (days < 1 && stability < 1) return NEW_CARD_TIER;
    return nearestTier(days >= 1 ? days : stability);
  }
  const value = (fields.scheduledDays ?? 0) >= 1
    ? fields.scheduledDays!
    : (fields.stability ?? 0) >= 1 ? fields.stability! : LADDER_DAYS[1]!;
  return nearestTier(value);
}

/** SPEC §5.16: due − now for ratings 1–4 (10 minutes / stay / next / skip). */
export function previewIntervals(
  fields: SrsCardFields,
  now = new Date(),
  options: { maxIntervalDays?: MaxIntervalDays } = {},
): [number, number, number, number] {
  const maxTier = options.maxIntervalDays === undefined ? MAX_TIER : tierForMaxInterval(options.maxIntervalDays);
  const current = Math.min(resolveTier(fields), maxTier);
  const tiers = [
    0,
    current,
    Math.min(current + 1, maxTier),
    Math.min(current + 2, maxTier),
  ];
  void now;
  return tiers.map((tier) => tierMs(tier)) as [number, number, number, number];
}

/** SPEC §5.16: apply one of the four ladder directions. */
export function applyRating(
  fields: SrsCardFields,
  rating: Rating,
  now = new Date(),
  options: { maxIntervalDays?: MaxIntervalDays } = {},
): {
  card: PersistedCardFields;
  log: CompletedReviewLog;
} {
  const maxTier = options.maxIntervalDays === undefined ? MAX_TIER : tierForMaxInterval(options.maxIntervalDays);
  const current = Math.min(resolveTier(fields), maxTier);
  const tier = rating === 1
    ? 0
    : rating === 2
      ? current
      : Math.min(current + (rating === 4 ? 2 : 1), maxTier);
  const previousState = fields.state ?? 0;
  const state = rating === 1
    ? (previousState === 2 || previousState === 3 ? 3 : 1)
    : tier === 0
      ? (previousState === 3 ? 3 : 1)
      : 2;
  const days = LADDER_DAYS[tier]!;
  const due = new Date(now.getTime() + tierMs(tier)).toISOString();
  const lapses = (fields.lapses ?? 0) + (rating === 1 && previousState === 2 ? 1 : 0);

  return {
    card: {
      due,
      stability: days,
      difficultyFsrs: fields.difficultyFsrs ?? 0,
      scheduledDays: days,
      learningSteps: tier,
      reps: (fields.reps ?? 0) + 1,
      lapses,
      state,
      lastReview: now.toISOString(),
    },
    log: {
      rating,
      state,
      due,
      stability: days,
      difficulty: LADDER_DIFFICULTY,
      scheduledDays: days,
      review: now.toISOString(),
    },
  };
}

export function newCardFields(now: Date): PersistedCardFields {
  return {
    due: now.toISOString(),
    stability: 0,
    difficultyFsrs: 0,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    lastReview: null,
  };
}