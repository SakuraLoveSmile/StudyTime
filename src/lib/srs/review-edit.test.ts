// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, notInArray } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase, type Db } from '@/lib/db/client';
import { cards } from '@/lib/db/schema';
import { getCard, setCardMarked, updateAdoptedCard } from '@/lib/db/repo';
import { getMarkedCards, getReviewQueue } from '@/lib/view/live';
import { seedDemo } from '../../../scripts/seed';
import { reviewBrowserDigest } from './review-browser';
import { markReviewStep, openReviewSession, rateReviewStep, undoReviewStep } from './review-resume';
import { editAdoptedCard, handleMarkedCard, writeOwnCard } from './card-changes';
import type { ReviewSessionSnapshot } from './review-session-types';

const a = reviewBrowserDigest('b83ace51-97d7-4d03-af6b-817bf4d64ee1')!;
const b = reviewBrowserDigest('33e8214f-66ca-4b7a-a03f-72aaad241e7b')!;
const now = new Date(2026, 11, 19, 14, 20);
const nextDay = new Date(2026, 11, 20, 14, 20);
let dir: string;
let db: Db;

function active(snapshot: ReviewSessionSnapshot) {
  if (snapshot.phase !== 'active') throw new Error(`expected active, got ${snapshot.phase}`);
  return snapshot;
}
function narrow(n: number): string[] {
  const ids = getReviewQueue(now, db).queue.slice(0, n).map((card) => card.id);
  db.update(cards).set({ pausedAt: now.toISOString() }).where(notInArray(cards.id, ids)).run();
  return ids;
}
const schedule = (id: string) => {
  const card = getCard(id, db)!;
  return {
    due: card.due, stability: card.stability, difficultyFsrs: card.difficultyFsrs,
    scheduledDays: card.scheduledDays, learningSteps: card.learningSteps, reps: card.reps,
    lapses: card.lapses, state: card.state, lastReview: card.lastReview,
  };
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shixi-review-edit-'));
  db = openDatabase(join(dir, 'shixi.db'));
  seedDemo(db, now);
});
afterEach(() => {
  closeDatabase(db);
  rmSync(dir, { recursive: true, force: true });
});

describe('P2-09 mark, undo and card changes', () => {
  it('B-FX-01 B-FX-09 marks without touching the schedule and undoes back to the old place', () => {
    const [x, y] = narrow(2);
    const initial = active(openReviewSession(a, now, db));
    const before = schedule(x!);
    const marked = markReviewStep(a, initial.step, now, db);
    expect(marked.phase).toBe('active');
    expect(marked).toMatchObject({ index: 1, total: 1, last: { kind: 'marked', cardId: x } });
    expect(active(marked).card.id).toBe(y);
    expect(schedule(x!)).toEqual(before);
    expect(getMarkedCards(db).map((card) => card.id)).toEqual([x]);
    expect(marked.due).toBe(initial.due - 1);

    const last = marked.last!;
    const undone = undoReviewStep(a, { id: last.id, day: last.day }, now, db);
    expect(undone.outcome).toBe('undone');
    expect(undone.snapshot).toMatchObject({
      phase: 'active', index: 1, total: 2, last: null,
      card: { id: x },
    });
    expect(getCard(x!, db)?.markedAt).toBeNull();
    const repeat = undoReviewStep(a, { id: last.id, day: last.day }, now, db);
    expect(repeat.outcome).toBe('undone');
    expect(active(repeat.snapshot).card.id).toBe(x);
    expect(active(repeat.snapshot).total).toBe(2);
  });

  it('B-FX-08 undoes every rating and restores the nine fields and reviews row', () => {
    for (const rating of [1, 2, 3, 4] as const) {
      closeDatabase(db);
      dir = mkdtempSync(join(tmpdir(), 'shixi-review-edit-'));
      db = openDatabase(join(dir, 'shixi.db'));
      seedDemo(db, now);
      const [x] = narrow(1);
      const before = schedule(x!);
      const countBefore = (db.$client.prepare('select count(*) as count from reviews').get() as { count: number }).count;
      const initial = active(openReviewSession(a, now, db));
      const rated = rateReviewStep(a, initial.step, rating, now, db);
      const last = rated.last!;
      expect(last.kind).toBe('rated');
      const undone = undoReviewStep(a, { id: last.id, day: last.day }, now, db);
      expect(undone.outcome).toBe('undone');
      expect(active(undone.snapshot)).toMatchObject({ card: { id: x }, index: 1, total: 1 });
      expect(schedule(x!)).toEqual(before);
      const countAfter = (db.$client.prepare('select count(*) as count from reviews').get() as { count: number }).count;
      expect(countAfter).toBe(countBefore);
    }
  });

  it('B-FX-66 undo normalizes a card returned at the tail by another browser', () => {
    const [x, y] = narrow(2);
    const initial = active(openReviewSession(a, now, db));
    const bs = active(openReviewSession(b, now, db));
    rateReviewStep(a, initial.step, 2, now, db);
    markReviewStep(b, bs.step, now, db);
    const returned = handleMarkedCard(x!, 'back', now, db);
    expect(returned.outcome).toBe('done');
    const last = active(openReviewSession(a, now, db));
    expect(last.last).toMatchObject({ kind: 'rated', cardId: x });
    const undone = undoReviewStep(a, { id: last.last!.id, day: last.last!.day }, now, db);
    expect(undone.outcome).toBe('undone');
    expect(active(undone.snapshot)).toMatchObject({
      card: { id: x }, index: 1, total: 2,
    });
    const raw = db.$client.prepare('select queue, cursor from review_sessions where browser_digest = ?').get(a) as { queue: string; cursor: number };
    expect(JSON.parse(raw.queue)).toEqual([x, y]);
    expect(raw.cursor).toBe(0);
    // no unanswered suffix holds one card twice
    const suffix = JSON.parse(raw.queue).slice(raw.cursor);
    expect(new Set(suffix).size).toBe(suffix.length);
  });

  it('B-FX-67 an old displayed day refuses before looking for the old row', () => {
    const [x] = narrow(1);
    const initial = active(openReviewSession(a, now, db));
    const rated = rateReviewStep(a, initial.step, 3, now, db);
    const last = rated.last!;
    const before = schedule(x!);
    openReviewSession(b, nextDay, db);
    const undone = undoReviewStep(a, { id: last.id, day: last.day }, nextDay, db);
    expect(undone.outcome).toBe('refused-day');
    expect(schedule(x!)).toEqual(before);
    expect(undone.snapshot.last).toBeNull();
    // client day never authorizes: same id but today
    const forged = undoReviewStep(a, { id: last.id, day: '2026-12-20' }, nextDay, db);
    expect(forged.outcome).not.toBe('undone');
    expect(schedule(x!)).toEqual(before);
  });

  it('B-FX-24 B-FX-25 handles a waiting card and ends its waiting', () => {
    const [x] = narrow(1);
    const initial = active(openReviewSession(a, now, db));
    markReviewStep(a, initial.step, now, db);
    const before = schedule(x!);
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, x!)).run();
    const paused = handleMarkedCard(x!, 'paused', now, db);
    expect(paused.outcome).toBe('done');
    expect(getCard(x!, db)?.pausedAt).toBeTruthy();
    expect(getCard(x!, db)?.markedAt).toBeNull();
    expect(schedule(x!)).toEqual(before);
  });

  it('B-FX-27 B-FX-29 saves an edit and clears the waiting state', () => {
    const [x] = narrow(1);
    const initial = active(openReviewSession(a, now, db));
    markReviewStep(a, initial.step, now, db);
    const result = editAdoptedCard(x!, {
      q: '新的题目', one: '新答案', ptsText: 'a\nb', deep: 'd', quote: getCard(x!, db)!.quote,
    }, now, db);
    expect(result.outcome).toBe('done');
    const card = getCard(x!, db)!;
    expect(card.q).toBe('新的题目');
    expect(card.markedAt).toBeNull();
    const notWaiting = editAdoptedCard(x!, {
      q: '再改一次', one: '新答案', ptsText: '', deep: '', quote: card.quote,
    }, now, db);
    expect(notWaiting.outcome).toBe('gone');
    expect(getCard(x!, db)?.q).toBe('再改一次');
  });

  it('B-FX-44 B-FX-46 writes an own card once and retries with the same ID', () => {
    const source = db.$client.prepare('select id from sources limit 1').get() as { id: string };
    const section = db.$client.prepare('select id, idx, title from lesson_sections where source_id = ? order by idx limit 1').get(source.id) as { id: string; idx: number; title: string };
    const id = '11111111-1111-4111-8111-111111111111';
    const input = {
      id, sourceId: source.id, sectionId: section.id,
      values: { q: '自编题目', one: '自编答案', ptsText: '', deep: '', quote: '' },
    };
    const card = writeOwnCard(input, now, db);
    expect(card.kind).toBe('own');
    expect(card.status).toBe('adopted');
    writeOwnCard({ ...input, values: { ...input.values, one: '改过的答案' } }, now, db);
    const count = db.$client.prepare("select count(*) as count from cards where kind = 'own'").get() as { count: number };
    expect(count.count).toBe(1);
    expect(getCard(id, db)?.one).toBe('改过的答案');
    expect(card.quote).toBe('');
    expect(card.quoteVerified).toBe(false);
    expect(card.followups).toEqual([]);
    expect(card.whereKind).toBe('section');
    expect(card.whereN).toBe(section.idx);
  });

  it('IF-02 inSchedule keeps waiting cards out of due and queue', () => {
    const [x] = narrow(1);
    const before = openReviewSession(a, now, db).due;
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, x!)).run();
    const queue = getReviewQueue(now, db);
    expect(queue.queue.some((card) => card.id === x)).toBe(false);
    expect(queue.due).toBe(before - 1);
    expect(setCardMarked(x!, null, db)?.markedAt).toBeNull();
    expect(getReviewQueue(now, db).queue.some((card) => card.id === x)).toBe(true);
    updateAdoptedCard(x!, {
      q: getCard(x!, db)!.q, one: getCard(x!, db)!.one, pts: [], deep: '',
      quote: getCard(x!, db)!.quote, quoteBefore: '', quoteAfter: '', quoteVerified: true, editedAt: now.toISOString(),
    }, db);
  });
});
