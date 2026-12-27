// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, ne, notInArray } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase, type Db } from '@/lib/db/client';
import { cards, reviewSessions } from '@/lib/db/schema';
import { getReviewQueue } from '@/lib/view/live';
import { seedDemo } from '../../../scripts/seed';
import { reviewBrowserDigest } from './review-browser';
import { openReviewSession, previewReviewSession, rateReviewStep } from './review-resume';
import type { ReviewSessionSnapshot } from './review-session-types';

const sameBrowser = reviewBrowserDigest('b83ace51-97d7-4d03-af6b-817bf4d64ee1')!;
const anotherBrowser = reviewBrowserDigest('33e8214f-66ca-4b7a-a03f-72aaad241e7b')!;
const now = new Date(2026, 11, 19, 14, 20);
const dayAfter = new Date(2026, 11, 20, 14, 20);

let dir: string;
let db: Db;

function active(snapshot: ReviewSessionSnapshot) {
  expect(snapshot.phase).toBe('active');
  if (snapshot.phase !== 'active') throw new Error('missing fixture queue');
  return snapshot;
}

function countReviews() {
  return db.$client.prepare('SELECT count(*) AS count FROM reviews').get();
}

function narrowQueue(n: number): string[] {
  const ids = getReviewQueue(now, db).queue.slice(0, n).map(({ id }) => id);
  expect(ids).toHaveLength(n);
  db.update(cards).set({ pausedAt: now.toISOString() }).where(notInArray(cards.id, ids)).run();
  return ids;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shixi-review-resume-'));
  db = openDatabase(join(dir, 'shixi.db'));
  seedDemo(db, now);
});

afterEach(() => {
  closeDatabase(db);
  rmSync(dir, { recursive: true, force: true });
});

describe('same browser same-day review', () => {
  it('reuses position and denominator on reopen and a stale action cannot duplicate a committed score', () => {
    const [first, second] = narrowQueue(2);
    const initial = active(openReviewSession(sameBrowser, now, db));
    expect(initial).toMatchObject({ step: { cardId: first }, index: 1, total: 2 });
    const before = countReviews() as { count: number };
    // Deliberately discard the response as if the browser had closed.
    rateReviewStep(sameBrowser, initial.step, 3, now, db);
    const reopened = active(openReviewSession(sameBrowser, now, db));
    expect(reopened).toMatchObject({ step: { cardId: second }, index: 2, total: 2 });
    expect(rateReviewStep(sameBrowser, initial.step, 3, now, db)).toEqual(reopened);
    expect(countReviews()).toEqual({ count: before.count + 1 });
  });

  it('preserves Again at the tail and scores that later occurrence exactly once', () => {
    const [first] = narrowQueue(2);
    const initial = active(openReviewSession(sameBrowser, now, db));
    const second = active(rateReviewStep(sameBrowser, initial.step, 1, now, db));
    expect(openReviewSession(sameBrowser, now, db)).toEqual(second);
    const retry = active(rateReviewStep(sameBrowser, second.step, 3, now, db));
    expect(retry).toMatchObject({ step: { cardId: first }, index: 3, total: 3 });
    expect(rateReviewStep(sameBrowser, initial.step, 1, now, db)).toEqual(retry);
    const before = countReviews() as { count: number };
    const done = rateReviewStep(sameBrowser, retry.step, 3, now, db);
    expect(done).toMatchObject({ phase: 'done', done: { count: 2, good: 1 } });
    expect(rateReviewStep(sameBrowser, retry.step, 3, now, db)).toEqual(done);
    expect(countReviews()).toEqual({ count: before.count + 1 });
    expect(openReviewSession(sameBrowser, now, db)).toMatchObject({ phase: 'empty' });
  });

  it('does not share session IDs or positions with a different browser and rejects yesterday’s step', () => {
    const [, second] = narrowQueue(2);
    const initial = active(openReviewSession(sameBrowser, now, db));
    rateReviewStep(sameBrowser, initial.step, 3, now, db);
    const own = active(openReviewSession(sameBrowser, now, db));
    const other = active(openReviewSession(anotherBrowser, now, db));
    expect(own).toMatchObject({ index: 2, total: 2 });
    expect(other).toMatchObject({ step: { cardId: second }, index: 1, total: 1 });
    expect(other.step.sessionId).not.toBe(own.step.sessionId);
    const before = countReviews();
    expect(rateReviewStep(anotherBrowser, own.step, 3, now, db)).toEqual(other);
    const tomorrow = active(rateReviewStep(sameBrowser, own.step, 3, dayAfter, db));
    expect(tomorrow).toMatchObject({ index: 1 });
    expect(tomorrow.step.sessionId).not.toBe(own.step.sessionId);
    expect(countReviews()).toEqual(before);
  });

  it('prunes paused and deleted unreviewed entries without moving the completed cursor', () => {
    const [, paused, deleted, last] = narrowQueue(4);
    const initial = active(openReviewSession(sameBrowser, now, db));
    const next = active(rateReviewStep(sameBrowser, initial.step, 3, now, db));
    db.update(cards).set({ pausedAt: now.toISOString() }).where(eq(cards.id, paused!)).run();
    db.update(cards).set({ deletedAt: now.toISOString() }).where(eq(cards.id, deleted!)).run();
    const before = countReviews();
    const repaired = rateReviewStep(sameBrowser, next.step, 3, now, db);
    expect(repaired).toMatchObject({ step: { cardId: last }, index: 2, total: 2 });
    expect(countReviews()).toEqual(before);
    expect(openReviewSession(sameBrowser, now, db)).toEqual(repaired);
  });

  it('keeps the visible step valid when another tab prunes only a later entry', () => {
    const [first, second, later] = narrowQueue(3);
    const previouslyOpen = active(openReviewSession(sameBrowser, now, db));
    db.update(cards).set({ pausedAt: now.toISOString() }).where(eq(cards.id, later!)).run();

    const reopened = active(openReviewSession(sameBrowser, now, db));
    expect(reopened).toMatchObject({ step: previouslyOpen.step, index: 1, total: 2 });
    const before = countReviews() as { count: number };
    const advanced = rateReviewStep(sameBrowser, previouslyOpen.step, 3, now, db);
    expect(advanced).toMatchObject({ step: { cardId: second }, index: 2, total: 2 });
    expect(db.$client.prepare('SELECT rating FROM reviews WHERE card_id = ? ORDER BY rowid DESC LIMIT 1').get(first))
      .toEqual({ rating: 3 });
    expect(countReviews()).toEqual({ count: before.count + 1 });
    expect(rateReviewStep(sameBrowser, previouslyOpen.step, 3, now, db)).toEqual(advanced);
    expect(countReviews()).toEqual({ count: before.count + 1 });
  });

  it.each(['reopen', 'stale current card'] as const)(
    'starts a due round immediately when every old entry is invalid (%s)',
    (route) => {
      const [first, newlyEligible] = narrowQueue(2);
      db.update(cards).set({ pausedAt: now.toISOString() }).where(eq(cards.id, newlyEligible!)).run();
      const previous = active(openReviewSession(sameBrowser, now, db));
      expect(previous).toMatchObject({ step: { cardId: first }, total: 1 });
      db.update(cards).set({ deletedAt: now.toISOString() }).where(eq(cards.id, first!)).run();
      db.update(cards).set({ pausedAt: null }).where(eq(cards.id, newlyEligible!)).run();
      const before = countReviews();

      const replacement = route === 'reopen'
        ? openReviewSession(sameBrowser, now, db)
        : rateReviewStep(sameBrowser, previous.step, 3, now, db);
      expect(replacement).toMatchObject({ phase: 'active', step: { cardId: newlyEligible }, index: 1, total: 1 });
      const next = active(replacement);
      expect(next.step.sessionId).not.toBe(previous.step.sessionId);
      expect(rateReviewStep(sameBrowser, previous.step, 3, now, db)).toEqual(next);
      expect(countReviews()).toEqual(before);
    },
  );

  it('keeps the original done statistic separate from the filtered empty-state forecast', () => {
    const [, paused] = getReviewQueue(now, db).queue;
    const [only] = narrowQueue(1);
    db.update(cards).set({ due: null }).where(ne(cards.id, only!)).run();
    db.update(cards).set({ due: dayAfter.toISOString(), state: 2 }).where(eq(cards.id, paused!.id)).run();

    const initial = active(openReviewSession(sameBrowser, now, db));
    expect(initial).toMatchObject({ total: 1 });
    const done = rateReviewStep(sameBrowser, initial.step, 3, now, db);
    const reopened = openReviewSession(sameBrowser, now, db);
    if (done.phase !== 'done' || reopened.phase !== 'empty') throw new Error('expected done followed by empty');
    expect(done.done.tomorrow).toBe(reopened.nextDue + 1);
  });

  it('rolls back card and review writes when the persisted cursor cannot be advanced', () => {
    const initial = active(openReviewSession(sameBrowser, now, db));
    const beforeCard = db.select().from(cards).where(eq(cards.id, initial.card.id)).get();
    const before = countReviews();
    db.$client.exec(`CREATE TRIGGER fail_cursor BEFORE UPDATE ON review_sessions
      BEGIN SELECT RAISE(ABORT, 'cursor update failed'); END`);
    expect(() => rateReviewStep(sameBrowser, initial.step, 3, now, db)).toThrow('cursor update failed');
    expect(db.select().from(cards).where(eq(cards.id, initial.card.id)).get()).toEqual(beforeCard);
    expect(countReviews()).toEqual(before);
    expect(openReviewSession(sameBrowser, now, db)).toEqual(initial);
  });

  it('does not create an anonymous pending round without a browser identifier', () => {
    expect(previewReviewSession(now, db)).toMatchObject({ phase: 'boot', index: 1 });
    expect(db.select().from(reviewSessions).all()).toEqual([]);
  });
});
