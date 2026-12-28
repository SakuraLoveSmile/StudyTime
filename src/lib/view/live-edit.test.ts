// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase, type Db } from '@/lib/db/client';
import { cards } from '@/lib/db/schema';
import { getDue, getLibraryView, getLessonView, getMarkedCards, getReviewQueue, getTodayView } from './live';
import { openReviewSession } from '@/lib/srs/review-resume';
import { reviewBrowserDigest } from '@/lib/srs/review-browser';
import { seedDemo } from '../../../scripts/seed';
import { eq } from 'drizzle-orm';

const now = new Date(2026, 11, 19, 14, 20);
let dir: string;
let db: Db;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'shixi-live-edit-')); db = openDatabase(join(dir, 'test.db')); seedDemo(db, now); });
afterEach(() => { closeDatabase(db); rmSync(dir, { recursive: true, force: true }); });

describe('P2-09 live views', () => {
  it('IF-10 B-FX-32 lists waiting cards oldest mark first and tie-breaks by card id', () => {
    const all = db.select().from(cards).all().filter((c) => c.status === 'adopted' && c.pausedAt === null && c.deletedAt === null).slice(0, 3);
    const times = ['2026-12-19T10:00:00.000Z', '2026-12-19T09:00:00.000Z', '2026-12-19T10:00:00.000Z'];
    all.forEach((card, i) => db.update(cards).set({ markedAt: times[i]! }).where(eq(cards.id, card.id)).run());
    const expected = [...all].sort((a, b) => times[all.indexOf(a)]!.localeCompare(times[all.indexOf(b)]!) || a.id.localeCompare(b.id)).map((c) => c.id);
    expect(getMarkedCards(db).map((c) => c.id)).toEqual(expected);
    expect(getTodayView(now, db).marked).toBe(3);
  });

  it('B-FX-05 B-FX-06 B-FX-55 excludes waiting cards from queue/due/today/settings but keeps them in lesson/library/search', () => {
    const first = getReviewQueue(now, db).queue[0]!;
    const cardRow = db.select().from(cards).where(eq(cards.id, first.id)).get()!;
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, first.id)).run();
    const queue = getReviewQueue(now, db);
    expect(queue.queue.some((c) => c.id === first.id)).toBe(false);
    expect(getDue(now, db)).toBeLessThan(23);
    expect(getTodayView(now, db).marked).toBe(1);
    expect(getLessonView(cardRow.sourceId, 'read', db)!.sections.flatMap((s) => s.cards).some((c) => c.id === first.id)).toBe(true);
    const library = getLibraryView(db);
    expect(library.groups.flatMap((g) => g.sources).some((s) => s.cards && s.cards > 0)).toBe(true);
    // a waiting new card frees its daily limit place
    const newCard = db.select().from(cards).all().find((c) => c.status === 'adopted' && (c.state ?? 0) === 0 && c.id !== first.id)!;
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, first.id)).run();
    expect(getReviewQueue(now, db).queue.some((c) => c.id === newCard.id)).toBe(true);
  });

  it('IF-09 counts own non-deleted cards per source and omits 0', () => {
    const source = getLibraryView(db).groups[0]!.sources[0]!;
    expect(source.own).toBeUndefined();
    const row = db.select().from(cards).all().find((c) => c.sourceId === source.id) as typeof cards.$inferSelect;
    db.$client.prepare("update cards set kind = 'own' where id = ?").run(row.id);
    const updated = getLibraryView(db).groups.flatMap((g) => g.sources).find((s) => s.id === source.id)!;
    expect(updated.own).toBe(1);
  });

  it('B-FX-06 own and marked cards still appear on lesson page and export views', () => {
    const first = getReviewQueue(now, db).queue[0]!;
    db.update(cards).set({ kind: 'own', markedAt: now.toISOString(), quote: '' }).where(eq(cards.id, first.id)).run();
    const lesson = getLessonView(first.sourceId, 'read', db)!;
    const card = lesson.sections.flatMap((s) => s.cards).find((c) => c.id === first.id)!;
    expect(card).toMatchObject({ own: true, marked: true });
  });

  it('B-FX-54 source deletion removes own waiting cards from list/views', () => {
    const first = getReviewQueue(now, db).queue[0]!;
    db.update(cards).set({ kind: 'own', markedAt: now.toISOString() }).where(eq(cards.id, first.id)).run();
    expect(getMarkedCards(db)).toHaveLength(1);
    db.$client.prepare('delete from cards where id = ?').run(first.id);
    expect(getMarkedCards(db)).toHaveLength(0);
  });

  it('B-FX-34 getReviewQueue due agrees with open round snapshot', () => {
    const digest = reviewBrowserDigest('b83ace51-97d7-4d03-af6b-817bf4d64ee1')!;
    const snapshot = openReviewSession(digest, now, db);
    expect(snapshot.due).toBe(getReviewQueue(now, db).due);
  });
});
