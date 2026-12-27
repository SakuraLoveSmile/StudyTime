// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/lib/db/client';
import { cards } from '@/lib/db/schema';
import { createSource, insertDrafts, saveSourceText, setLesson } from '@/lib/db/repo';
import { repairOrphanedLessonSections } from '@/lib/distill/lesson-links';
import { getDue } from './live';

const text = 'ANCHOR_ONE ' + 'a'.repeat(20) + ' ORPHAN_ONE ' + 'b'.repeat(20)
  + ' ANCHOR_TWO ' + 'c'.repeat(15) + ' ORPHAN_TWO ' + 'd'.repeat(10) + ' ANCHOR_THREE';

let dir: string;
let db: Db;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-repair-'));
  db = openDatabase(path.join(dir, 'test.db'));
});
afterEach(() => {
  db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function draft(quote: string, lessonSectionId: string | null) {
  return {
    q: `q ${quote}`, one: 'one', pts: ['p'], deep: 'deep', followups: [], difficulty: 1 as const, kind: 'qa' as const,
    quote, quoteVerified: true, where: { kind: 'section' as const, n: 1, title: 's1' }, lessonSectionId,
  };
}

describe('startup lesson-section backfill', () => {
  it('links orphaned adopted cards on first access, only changes lesson_section_id and is idempotent', () => {
    const source = createSource({ kind: 'text', title: 'text', status: 'ready' }, db);
    saveSourceText(source.id, text, [{ title: 'all', start: 0, end: text.length }], db);
    const [s1, s2, s3] = setLesson(source.id, ['a', 'b', 'c'], [{ title: 's1' }, { title: 's2' }, { title: 's3' }], db);
    insertDrafts(source.id, [
      draft('ANCHOR_ONE', s1!.id), draft('ANCHOR_TWO', s2!.id), draft('ANCHOR_THREE', s3!.id),
    ], db);
    const orphans = insertDrafts(source.id, [
      draft('ORPHAN_ONE', null), draft('ANCHOR_TWO', null), draft('not in the source', null),
      draft('ORPHAN_TWO', null), draft('ORPHAN_TWO', null), draft('ANCHOR_ONE', null), draft('ANCHOR_ONE', null),
    ], db);
    const [tie, nearTwo, missing, deleted, pending, paused, discarded] = orphans;
    for (const card of [tie!, nearTwo!, missing!, deleted!, paused!]) {
      db.update(cards).set({ status: 'adopted', adoptedAt: new Date().toISOString() }).where(eq(cards.id, card.id)).run();
    }
    db.update(cards).set({ deletedAt: new Date().toISOString() }).where(eq(cards.id, deleted!.id)).run();
    db.update(cards).set({ pausedAt: new Date().toISOString() }).where(eq(cards.id, paused!.id)).run();
    db.update(cards).set({ status: 'discarded' }).where(eq(cards.id, discarded!.id)).run();
    const before = db.select().from(cards).where(eq(cards.id, tie!.id)).get()!;

    expect(getDue(new Date(), db)).toBeGreaterThanOrEqual(0);

    const after = (id: string) => db.select().from(cards).where(eq(cards.id, id)).get()!;
    expect(after(tie!.id).lessonSectionId).toBe(s1!.id); // tie between anchor 0 and 100 goes to the earlier anchor
    expect(after(nearTwo!.id).lessonSectionId).toBe(s2!.id); // exact same quote as the section-2 anchor
    expect(after(missing!.id).lessonSectionId).toBe(s3!.id); // quote not in the source goes to the last section
    expect(after(deleted!.id).lessonSectionId).toBeNull();
    expect(after(pending!.id).lessonSectionId).toBeNull();
    expect(after(paused!.id).lessonSectionId).toBe(s1!.id); // paused adopted cards are still repaired
    expect(after(discarded!.id).lessonSectionId).toBeNull();
    expect({ ...after(tie!.id), lessonSectionId: null }).toEqual({ ...before, lessonSectionId: null });

    const snapshot = db.select().from(cards).all();
    expect(getDue(new Date(), db)).toBeGreaterThanOrEqual(0);
    expect(db.select().from(cards).all()).toEqual(snapshot);
  });

  it('uses the last section without stored text and keeps null when there are no lesson sections', () => {
    const noText = createSource({ kind: 'text', title: 'no text', status: 'ready' }, db);
    const [, last] = setLesson(noText.id, ['a', 'b', 'c'], [{ title: 'one' }, { title: 'two' }], db);
    const [orphanNoText] = insertDrafts(noText.id, [draft('missing quote', null)], db);
    db.update(cards).set({ status: 'adopted', adoptedAt: new Date().toISOString() }).where(eq(cards.id, orphanNoText!.id)).run();

    const noLesson = createSource({ kind: 'text', title: 'no lesson', status: 'ready' }, db);
    const [orphanNoLesson] = insertDrafts(noLesson.id, [draft('missing quote', null)], db);
    db.update(cards).set({ status: 'adopted', adoptedAt: new Date().toISOString() }).where(eq(cards.id, orphanNoLesson!.id)).run();

    expect(repairOrphanedLessonSections(db)).toBe(1);
    const after = (id: string) => db.select().from(cards).where(eq(cards.id, id)).get()!;
    expect(after(orphanNoText!.id).lessonSectionId).toBe(last!.id);
    expect(after(orphanNoLesson!.id).lessonSectionId).toBeNull();
  });
});
