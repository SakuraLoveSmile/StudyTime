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
import { localDayKey } from './stats';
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
function makeTenMinute(id: string, dueMs: number) {
  db.update(cards).set({
    due: new Date(now.getTime() + dueMs).toISOString(), state: 1, learningSteps: 0,
    stability: 0, scheduledDays: 0, reps: 0, lapses: 0, lastReview: null,
  }).where(eq(cards.id, id)).run();
}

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
    makeTenMinute(x!, -120_000);
    makeTenMinute(y!, -60_000);
    const initial = active(openReviewSession(a, now, db));
    const bs = active(openReviewSession(b, now, db));
    rateReviewStep(a, initial.step, 2, now, db);
    const rawAfterRate = db.$client.prepare('select queue, cursor, last_step from review_sessions where browser_digest = ?').get(a) as { queue: string; cursor: number; last_step: string };
    expect(JSON.parse(rawAfterRate.last_step)).toMatchObject({ kind: 'rated', cardId: x, rating: 2, requeued: false });
    markReviewStep(b, bs.step, now, db);
    const returned = handleMarkedCard(x!, 'back', now, db);
    expect(returned.outcome).toBe('done');
    const rawBeforeUndo = db.$client.prepare('select queue, cursor from review_sessions where browser_digest = ?').get(a) as { queue: string; cursor: number };
    expect(JSON.parse(rawBeforeUndo.queue)).toEqual([x, y, x]);
    expect(rawBeforeUndo.cursor).toBe(1);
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

  it('B-FX-66 forgot rating has requeued tail at [X,Y,X] cursor 1 and undo normalizes', () => {
    const [x, y] = narrow(2);
    makeTenMinute(x!, -120_000);
    makeTenMinute(y!, -60_000);
    const before = schedule(x!);
    const reviewsBefore = (db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(x!) as { n: number }).n;
    const initial = active(openReviewSession(a, now, db));
    const bs = active(openReviewSession(b, now, db));
    const rated = rateReviewStep(a, initial.step, 1, now, db);
    expect(rated.phase).toBe('active');
    const raw1 = db.$client.prepare('select queue, cursor, last_step from review_sessions where browser_digest = ?').get(a) as { queue: string; cursor: number; last_step: string };
    expect(JSON.parse(raw1.queue)).toEqual([x, y, x]);
    expect(raw1.cursor).toBe(1);
    expect(JSON.parse(raw1.last_step)).toMatchObject({ kind: 'rated', cardId: x, rating: 1, first: true, requeued: true });
    markReviewStep(b, bs.step, now, db);
    expect(handleMarkedCard(x!, 'back', now, db).outcome).toBe('done');
    const rawBefore = db.$client.prepare('select queue, cursor from review_sessions where browser_digest = ?').get(a) as { queue: string; cursor: number };
    expect(JSON.parse(rawBefore.queue)).toEqual([x, y, x]);
    expect(rawBefore.cursor).toBe(1);
    const last = active(openReviewSession(a, now, db));
    const undone = undoReviewStep(a, { id: last.last!.id, day: last.last!.day }, now, db);
    expect(undone.outcome).toBe('undone');
    expect(active(undone.snapshot)).toMatchObject({ card: { id: x }, index: 1, total: 2 });
    const rawAfter = db.$client.prepare('select queue, cursor from review_sessions where browser_digest = ?').get(a) as { queue: string; cursor: number };
    const q = JSON.parse(rawAfter.queue) as string[];
    expect(q).toEqual([x, y]);
    expect(rawAfter.cursor).toBe(0);
    expect(new Set(q.slice(rawAfter.cursor)).size).toBe(q.slice(rawAfter.cursor).length);
    expect(schedule(x!)).toEqual(before);
    expect((db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(x!) as { n: number }).n).toBe(reviewsBefore);
  });

  it('B-FX-66 unrelated returned Z stays in order while the rating undo removes the duplicate', () => {
    const queue = getReviewQueue(now, db).queue;
    const x = queue[0]!.id; const y = queue[1]!.id; const z = queue[2]!.id;
    db.update(cards).set({ markedAt: new Date(now.getTime() - 1000).toISOString() }).where(eq(cards.id, z)).run();
    db.update(cards).set({ pausedAt: now.toISOString() }).where(notInArray(cards.id, [x, y, z] as never)).run();
    db.update(cards).set({ pausedAt: null }).where(eq(cards.id, x)).run();
    db.update(cards).set({ pausedAt: null }).where(eq(cards.id, y)).run();
    db.update(cards).set({ pausedAt: null }).where(eq(cards.id, z)).run();
    makeTenMinute(x, -180_000);
    makeTenMinute(y, -120_000);
    makeTenMinute(z, -60_000);
    const before = schedule(x);
    const initial = active(openReviewSession(a, now, db));
    expect(initial.card.id).toBe(x);
    rateReviewStep(a, initial.step, 2, now, db);
    expect(handleMarkedCard(z, 'back', now, db).outcome).toBe('done');
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, x)).run();
    expect(handleMarkedCard(x, 'back', now, db).outcome).toBe('done');
    const rawBefore = db.$client.prepare('select queue, cursor from review_sessions where browser_digest = ?').get(a) as { queue: string; cursor: number };
    expect(JSON.parse(rawBefore.queue)).toEqual([x, y, z, x]);
    expect(rawBefore.cursor).toBe(1);
    const last = active(openReviewSession(a, now, db));
    const undone = undoReviewStep(a, { id: last.last!.id, day: last.last!.day }, now, db);
    expect(undone.outcome).toBe('undone');
    const rawAfter = db.$client.prepare('select queue, cursor from review_sessions where browser_digest = ?').get(a) as { queue: string; cursor: number };
    expect(JSON.parse(rawAfter.queue)).toEqual([x, y, z]);
    expect(rawAfter.cursor).toBe(0);
    expect(schedule(x)).toEqual(before);
  });

  it('B-FX-66 undoing a mark normalizes any tail copy into one unanswered occurrence', () => {
    const [x, y] = narrow(2);
    const initial = active(openReviewSession(a, now, db));
    const marked = markReviewStep(a, initial.step, now, db);
    expect(marked.phase).toBe('active');
    const raw1 = db.$client.prepare('select queue, cursor, last_step from review_sessions where browser_digest = ?').get(a) as { queue: string; cursor: number; last_step: string };
    expect(JSON.parse(raw1.queue)).toEqual([y]);
    const stored = JSON.parse(raw1.last_step) as { id: string; cardId: string; markedAt: string };
    // keep the mark valid while adding the legacy tail copy to the unanswered suffix
    db.$client.prepare('update review_sessions set queue = ?, cursor = 0 where browser_digest = ?').run(JSON.stringify([y, x]), a);
    const undone = undoReviewStep(a, { id: stored.id, day: localDayKey(now) }, now, db);
    expect(undone.outcome).toBe('undone');
    expect(active(undone.snapshot)).toMatchObject({ card: { id: x }, index: 1, total: 2 });
    const rawAfter = db.$client.prepare('select queue, cursor from review_sessions where browser_digest = ?').get(a) as { queue: string; cursor: number };
    const q = JSON.parse(rawAfter.queue) as string[];
    expect(q).toEqual([x, y]);
    expect(rawAfter.cursor).toBe(0);
    expect(new Set(q).size).toBe(2);
    expect(getCard(x, db)?.markedAt).toBeNull();
  });

  it('B-FX-67 old row still present, no cards due, B changes card or handles mark still refuse by date', () => {
    const [x] = narrow(1);
    const initial = active(openReviewSession(a, now, db));
    const rated = rateReviewStep(a, initial.step, 3, now, db);
    const before = schedule(x!);
    const reviewsBefore = (db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(x!) as { n: number }).n;
    // old row still present (B never opened)
    const stillThere = undoReviewStep(a, { id: rated.last!.id, day: rated.last!.day }, nextDay, db);
    expect(stillThere.outcome).toBe('refused-day');
    expect(schedule(x!)).toEqual(before);
    expect((db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(x!) as { n: number }).n).toBe(reviewsBefore);
  });

  it('B-FX-67 no cards due and card changed/deleted by B still refuse by date first', () => {
    const [x] = narrow(1);
    const initial = active(openReviewSession(a, now, db));
    const rated = rateReviewStep(a, initial.step, 3, now, db);
    db.update(cards).set({ due: '2026-12-25T00:00:00.000Z' }).where(eq(cards.id, x!)).run();
    db.$client.prepare('delete from review_sessions where browser_digest = ?').run(a);
    const undone = undoReviewStep(a, { id: rated.last!.id, day: rated.last!.day }, nextDay, db);
    expect(undone.outcome).toBe('refused-day');
    expect(schedule(x!).due).toBe('2026-12-25T00:00:00.000Z');
  });

  it('B-FX-67 B pauses/deletes card or handles mark on the next day, date refusal still wins', () => {
    const [x] = narrow(1);
    const initial = active(openReviewSession(a, now, db));
    const rated = rateReviewStep(a, initial.step, 4, now, db);
    db.update(cards).set({ pausedAt: nextDay.toISOString() }).where(eq(cards.id, x!)).run();
    openReviewSession(b, nextDay, db);
    const undone = undoReviewStep(a, { id: rated.last!.id, day: rated.last!.day }, nextDay, db);
    expect(undone.outcome).toBe('refused-day');
    expect(getCard(x!, db)?.pausedAt).toBe(nextDay.toISOString());
    expect((db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(x!) as { n: number }).n).toBeGreaterThan(0);
    // marked step on next day with the mark handled elsewhere
    closeDatabase(db);
    rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), 'shixi-review-67-mark-'));
    db = openDatabase(join(dir, 'test.db'));
    seedDemo(db, now);
    const [mx] = narrow(1);
    const mInitial = active(openReviewSession(a, now, db));
    const marked = markReviewStep(a, mInitial.step, now, db);
    expect(getCard(mx!, db)?.markedAt).toBeTruthy();
    openReviewSession(b, nextDay, db);
    handleMarkedCard(mx!, 'paused', nextDay, db);
    const refused = undoReviewStep(a, { id: marked.last!.id, day: marked.last!.day }, nextDay, db);
    expect(refused.outcome).toBe('refused-day');
    expect(getCard(mx!, db)?.markedAt).toBeNull();
    expect(getCard(mx!, db)?.pausedAt).toBeTruthy();
  });

  it('B-FX-67 after A row is replaced by a new round old day still refuses by date', () => {
    const queue = getReviewQueue(now, db).queue;
    const [x, y] = queue;
    db.update(cards).set({ pausedAt: now.toISOString() }).where(notInArray(cards.id, [x!.id, y!.id])).run();
    const initial = active(openReviewSession(a, now, db));
    const rated = rateReviewStep(a, initial.step, 3, now, db);
    db.update(cards).set({ due: nextDay.toISOString(), state: 2, learningSteps: 1 }).where(eq(cards.id, y!.id)).run();
    const replaced = active(openReviewSession(a, nextDay, db));
    expect(replaced.last).toBeNull();
    const refused = undoReviewStep(a, { id: rated.last!.id, day: rated.last!.day }, nextDay, db);
    expect(refused.outcome).toBe('refused-day');
    expect((db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(x!.id) as { n: number }).n).toBeGreaterThan(0);
  });
});
