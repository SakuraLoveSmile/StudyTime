// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase, type Db } from '@/lib/db/client';
import { cards, lessonSections, sourceTexts } from '@/lib/db/schema';
import { getCard, replaceSettings, saveOwnCard, setLesson } from '@/lib/db/repo';
import { repairOrphanedLessonSections } from '@/lib/distill/lesson-links';
import { searchCards } from '@/lib/db/search-repo';
import { getReviewQueue, getLessonView } from '@/lib/view/live';
import { buildReviewQueue, type QueueCard } from './queue';
import { seedDemo } from '../../../scripts/seed';
import { reviewBrowserDigest } from './review-browser';
import { markReviewStep, openReviewSession, rateReviewStep, undoReviewStep } from './review-resume';
import { editAdoptedCard, handleMarkedCard } from './card-changes';
import type { ReviewSessionSnapshot } from './review-session-types';

const a = reviewBrowserDigest('b83ace51-97d7-4d03-af6b-817bf4d64ee1')!;
const now = new Date(2026, 11, 19, 14, 20);
let dir: string;
let db: Db;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'shixi-review-extra-')); db = openDatabase(join(dir, 'test.db')); seedDemo(db, now); });
afterEach(() => { closeDatabase(db); rmSync(dir, { recursive: true, force: true }); });
function active(s: ReviewSessionSnapshot) { if (s.phase !== 'active') throw new Error('not active: ' + s.phase); return s; }
function narrow(n: number) {
  const ids = getReviewQueue(now, db).queue.slice(0, n).map((c) => c.id);
  for (const card of db.select().from(cards).all()) {
    if (!ids.includes(card.id)) db.update(cards).set({ pausedAt: now.toISOString() }).where(eq(cards.id, card.id)).run();
  }
  return ids;
}

describe('P2-09 extra behavior assertions', () => {
  it('B-FX-07 a waiting new card frees its place in the daily limit', () => {
    replaceSettings({ theme: 'system', fontScale: 1, dailyNewLimit: 1, maxIntervalDays: 365, modelId: null }, db);
    db.update(cards).set({ pausedAt: now.toISOString() }).run();
    const fresh = db.select().from(cards).all().filter((c) => c.status === 'adopted' && (c.state ?? 0) === 0).slice(0, 2);
    for (const card of db.select().from(cards).all()) {
      if (fresh.some((f) => f.id === card.id)) db.update(cards).set({ pausedAt: null }).where(eq(cards.id, card.id)).run();
    }
    const first = getReviewQueue(now, db).queue[0]!;
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, first.id)).run();
    const next = getReviewQueue(now, db).queue;
    expect(next).toHaveLength(1);
    expect(next[0]!.id).not.toBe(first.id);
  });

  it('B-FX-10 undo below a done round brings the last card back and counts it once', () => {
    const [x] = narrow(1);
    const initial = active(openReviewSession(a, now, db));
    const done = rateReviewStep(a, initial.step, 3, now, db);
    expect(done.phase).toBe('done');
    expect(done.last).toMatchObject({ kind: 'rated', cardId: x });
    const undone = undoReviewStep(a, { id: done.last!.id, day: done.last!.day }, now, db);
    expect(undone.outcome).toBe('undone');
    expect(undone.snapshot).toMatchObject({ phase: 'active', card: { id: x }, index: 1, total: 1 });
  });

  it('B-FX-11 refuses an undo when the card was changed or handled later and changes nothing', () => {
    const [x] = narrow(1);
    const initial = active(openReviewSession(a, now, db));
    const rated = rateReviewStep(a, initial.step, 2, now, db);
    const countAfterRating = (db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(x!) as { n: number }).n;
    const before = getCard(x!, db)!;
    db.update(cards).set({ pausedAt: now.toISOString() }).where(eq(cards.id, x!)).run();
    const refused = undoReviewStep(a, { id: rated.last!.id, day: rated.last!.day }, now, db);
    expect(refused.outcome).toBe('refused');
    const after = getCard(x!, db)!;
    expect(after.due).toBe(before.due);
    expect(after.pausedAt).not.toBeNull();
    expect((db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(x!) as { n: number }).n).toBe(countAfterRating);
  });

  it('B-FX-12 B-FX-15 a lost undo answer can be retried once and no second step is exposed', () => {
    const [x] = narrow(1);
    const initial = active(openReviewSession(a, now, db));
    const reviewsBefore = (db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(x!) as { n: number }).n;
    const rated = rateReviewStep(a, initial.step, 3, now, db);
    const target = { id: rated.last!.id, day: rated.last!.day };
    const first = undoReviewStep(a, target, now, db);
    const retry = undoReviewStep(a, target, now, db);
    expect(retry.outcome).toBe('undone');
    expect(retry.snapshot).toEqual(first.snapshot);
    expect((db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(x!) as { n: number }).n).toBe(reviewsBefore);
    expect(retry.snapshot.last).toBeNull();
    const next = active(openReviewSession(reviewBrowserDigest('33e8214f-66ca-4b7a-a03f-72aaad241e7b')!, now, db));
    expect(next.last).toBeNull();
  });

  it('B-FX-41 stores a changed quote with context, or unverified when missing or source text gone', () => {
    const card = db.select().from(cards).all().find((c) => c.status === 'adopted' && c.quote.length > 4)!;
    const text = `前文。补充原句。后文。${card.quote}`;
    db.$client.prepare('insert or replace into source_texts (source_id, text, chars) values (?, ?, ?)').run(card.sourceId, text, text.length);
    editAdoptedCard(card.id, { q: card.q, one: card.one, ptsText: card.pts.join('\n'), deep: card.deep, quote: '补充原句。' }, now, db);
    const found = getCard(card.id, db)!;
    expect(found.quoteVerified).toBe(true);
    expect(found.quote).toBe('补充原句。');
    editAdoptedCard(card.id, { q: card.q, one: card.one, ptsText: card.pts.join('\n'), deep: card.deep, quote: '原文没有这句' }, now, db);
    expect(getCard(card.id, db)).toMatchObject({ quoteVerified: false, quoteBefore: '', quoteAfter: '' });
    db.delete(sourceTexts).where(eq(sourceTexts.sourceId, card.sourceId)).run();
    editAdoptedCard(card.id, { q: card.q, one: card.one, ptsText: card.pts.join('\n'), deep: card.deep, quote: '仍然找不到' }, now, db);
    expect(getCard(card.id, db)?.quoteVerified).toBe(false);
  });

  it('B-FX-68 a client supplied day never authorizes an undo', () => {
    const [x] = narrow(1);
    const initial = active(openReviewSession(a, now, db));
    const rated = rateReviewStep(a, initial.step, 4, now, db);
    const before = getCard(x!, db)!.due;
    expect(undoReviewStep(a, { id: rated.last!.id, day: '2026-12-18' }, now, db).outcome).toBe('refused-day');
    expect(undoReviewStep(a, { id: 'other-id', day: rated.last!.day }, now, db).outcome).toBe('refused');
    expect(undoReviewStep(a, { id: rated.last!.id, day: '2026-12-20' }, now, db).outcome).toBe('refused');
    expect(() => undoReviewStep(a, { id: 'x', day: 'not-a-day' }, now, db)).toThrow();
    expect(getCard(x!, db)!.due).toBe(before);
    db.$client.prepare('delete from review_sessions where browser_digest = ?').run(a);
    expect(undoReviewStep(a, { id: rated.last!.id, day: rated.last!.day }, now, db).outcome).toBe('refused');
    expect(getCard(x!, db)!.due).toBe(before);
    // server row from another day
    db.$client.prepare('insert into review_sessions (browser_digest, session_id, day, queue, cursor, revision, first_ratings, last_step) values (?, ?, ?, ?, 0, 0, ?, ?)').run(
      a, 's2', '2026-12-18', JSON.stringify([x]), '[]', JSON.stringify({ kind: 'undone', id: rated.last!.id }));
    expect(undoReviewStep(a, { id: rated.last!.id, day: '2026-12-19' }, now, db).outcome).toBe('refused');
    expect(getCard(x!, db)!.due).toBe(before);
  });

  it('B-FX-48 B-FX-49 own cards come first among new cards and behave like cards', () => {
    const base = db.select().from(cards).all().find((c) => c.status === 'adopted' && (c.state ?? 0) === 0)!;
    const sourceId = base.sourceId;
    const section = db.$client.prepare('select id, idx, title from lesson_sections where source_id = ? order by idx limit 1').get(sourceId) as { id: string; idx: number; title: string };
    const id1 = '11111111-1111-4111-8111-111111111111';
    const id2 = '22222222-2222-4222-8222-222222222222';
    saveOwnCard({ id: id1, sourceId, lessonSectionId: section.id, where: { n: section.idx, title: section.title }, q: 'Own one', one: 'A', pts: [], deep: '', now }, db);
    saveOwnCard({ id: id2, sourceId, lessonSectionId: section.id, where: { n: section.idx, title: section.title }, q: 'Own two', one: 'B', pts: [], deep: '', now: new Date(now.getTime() + 1000) }, db);
    const queueCards: QueueCard[] = db.select().from(cards).all().filter((c) => c.status === 'adopted' && (c.state ?? 0) === 0).map((c) => ({
      id: c.id, status: c.status, state: c.state, due: c.due, createdAt: c.createdAt, sourceId: c.sourceId,
      sourceCreatedAt: c.createdAt, idx: c.idx, own: c.kind === 'own',
    }));
    const built = buildReviewQueue(queueCards, [], now, 2);
    expect(built.map((c) => c.id)).toEqual([id1, id2]);
    expect(searchCards('Own two', db).some((hit) => hit.cardId === id2)).toBe(true);
    replaceSettings({ theme: 'system', fontScale: 1, dailyNewLimit: 20, maxIntervalDays: 365, modelId: null }, db);
    for (const card of db.select().from(cards).all()) {
      if (card.id !== id1 && card.id !== id2) db.update(cards).set({ pausedAt: now.toISOString() }).where(eq(cards.id, card.id)).run();
    }
    const round = active(openReviewSession(a, now, db));
    const rated = rateReviewStep(a, round.step, 3, now, db);
    expect(rated.phase).toBe('active');
    const second = active(rated);
    markReviewStep(a, second.step, now, db);
    expect(getCard(id2, db)?.markedAt).toBeTruthy();
    handleMarkedCard(id2, 'paused', now, db);
    expect(getCard(id2, db)?.pausedAt).toBeTruthy();
    expect(handleMarkedCard(id2, 'deleted', now, db).outcome).toBe('gone');
    expect(getCard(id2, db)?.deletedAt).toBeNull();
    db.update(cards).set({ pausedAt: null, markedAt: now.toISOString() }).where(eq(cards.id, id2)).run();
    expect(handleMarkedCard(id2, 'deleted', now, db).outcome).toBe('done');
    expect(getCard(id2, db)?.deletedAt).toBeTruthy();
    editAdoptedCard(id1, { q: 'Own edited', one: 'A', ptsText: '', deep: '', quote: '' }, now, db);
    expect(getCard(id1, db)?.q).toBe('Own edited');
  });

  it('B-FX-51 after re-extraction an own card is in the last section, search finds it, and its data stays', () => {
    const base = db.select().from(cards).all().find((c) => c.status === 'adopted')!;
    const sourceId = base.sourceId;
    const first = db.$client.prepare('select id, idx, title from lesson_sections where source_id = ? order by idx limit 1').get(sourceId) as { id: string; idx: number; title: string };
    const id = '33333333-3333-4333-8333-333333333333';
    saveOwnCard({ id, sourceId, lessonSectionId: first.id, where: { n: first.idx, title: first.title }, q: 'Reextract own', one: 'Keep me', pts: [], deep: '', now }, db);
    const before = getCard(id, db)!;
    db.update(cards).set({ pausedAt: now.toISOString() }).where(eq(cards.id, id)).run();
    setLesson(sourceId, ['a', 'b', 'c'], [{ title: 'A' }, { title: 'B' }, { title: 'C' }], db);
    repairOrphanedLessonSections(db, sourceId);
    const after = getCard(id, db)!;
    const sections = db.select().from(lessonSections).where(eq(lessonSections.sourceId, sourceId)).all().sort((x, y) => x.idx - y.idx);
    expect(after.lessonSectionId).toBe(sections.at(-1)!.id);
    expect(after).toMatchObject({ q: before.q, one: before.one, kind: 'own', pausedAt: expect.any(String), whereKind: 'section', whereTitle: first.title, due: before.due, state: before.state });
    expect(searchCards('Reextract own', db).some((hit) => hit.cardId === id)).toBe(true);
    const view = getLessonView(sourceId, 'read', db)!;
    expect(view.sections.at(-1)!.cards.some((card) => card.id === id)).toBe(true);
  });
});
