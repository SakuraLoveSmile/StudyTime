// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/lib/db/client';
import { cards, decks, reviews, sources } from '@/lib/db/schema';
import { seedEmptyDatabase } from '../../../scripts/seed';
import { dueCounts, streakAndHeat } from '@/lib/srs/stats';
import { LADDER_DAYS, previewIntervals } from '@/lib/srs/scheduler';
import { getReviewQueue } from '@/lib/view/live';

let dir: string | null = null;
let db: Db | null = null;

function seeded(now = new Date(2026, 11, 5, 9)) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-seed-'));
  db = openDatabase(path.join(dir, 'demo.db'));
  const summary = seedEmptyDatabase(db, now);
  return { summary, now };
}

afterEach(() => {
  db?.$client.close();
  db = null;
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = null;
});

describe('demo seed', () => {
  it('creates four decks, seven sources and a due 23 queue (18 reviews + 5 new)', () => {
    const { summary, now } = seeded();
    expect(summary).toMatchObject({ decks: 4, sources: 7, cards: 80 });
    expect(db!.select().from(decks).all()).toHaveLength(4);
    expect(db!.select().from(sources).all()).toHaveLength(7);
    const cardRows = db!.select().from(cards).all();
    expect(cardRows).toHaveLength(80);
    const reviewRows = db!.select({ cardId: reviews.cardId, reviewedAt: reviews.reviewedAt }).from(reviews).all();
    const counts = dueCounts(cardRows, reviewRows, now);
    expect(counts).toMatchObject({ reviewDue: 18, newToday: 5, due: 23, dueTomorrow: 18 });
  });

  it('seeds 112 days of ratings with a 12-day streak', () => {
    const { now } = seeded();
    const reviewRows = db!.select({ cardId: reviews.cardId, reviewedAt: reviews.reviewedAt }).from(reviews).all();
    expect(reviewRows.length).toBeGreaterThan(100);
    const { streak, heat } = streakAndHeat(reviewRows, now);
    expect(streak).toBe(12);
    expect(heat).toHaveLength(112);
    expect(heat.some((level) => level === 3)).toBe(true);
  });

  it('varies the previews of the first 20 queue cards across states and stability', () => {
    const { now } = seeded();
    const view = getReviewQueue(now, db!);
    const first = view.queue.slice(0, 20);
    const previews = first.map((card) => previewIntervals(view.srs[card.id]!, now));
    const all = previews.flat();
    expect(all.some((ms) => ms > 0 && ms < 3_600_000)).toBe(true);
    expect(all.some((ms) => ms >= 5 * 86_400_000)).toBe(true);
    expect(new Set(previews.map((values) => values.join(','))).size).toBeGreaterThan(5);

    const mature = first
      .map((card) => view.srs[card.id]!)
      .filter((fields) => fields.state === 2 && (fields.stability ?? 0) >= 21);
    expect(new Set(mature.map((fields) => fields.learningSteps)).size).toBeGreaterThanOrEqual(4);
    for (const fields of mature) {
      expect(fields.learningSteps).toBeGreaterThanOrEqual(0);
      expect(fields.learningSteps).toBeLessThanOrEqual(9);
      expect(fields.stability).toBe(LADDER_DAYS[fields.learningSteps!]);
      expect(fields.scheduledDays).toBe(LADDER_DAYS[fields.learningSteps!]);
    }
  });

  it('resets cleanly and can seed twice without duplicate rows', () => {
    const { now } = seeded();
    seedEmptyDatabase(db!, now);
    expect(db!.select().from(cards).all()).toHaveLength(80);
    expect(db!.select().from(sources).all()).toHaveLength(7);
  });
});