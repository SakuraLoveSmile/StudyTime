// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, notInArray } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase, type Db } from '@/lib/db/client';
import { cards } from '@/lib/db/schema';
import { insertFollowupDraft, getCard } from '@/lib/db/repo';
import { getLessonView, getReviewQueue, getTodayView, getSettingsView, getDue } from '@/lib/view/live';
import { handleMarkedCard } from './card-changes';
import { followupKey } from '@/lib/followup/key';
import { seedDemo } from '../../../scripts/seed';
import { reviewBrowserDigest } from './review-browser';
import { openReviewSession, rateReviewStep, undoReviewStep } from './review-resume';
import type { ReviewSessionSnapshot } from './review-session-types';

const browser = reviewBrowserDigest('b83ace51-97d7-4d03-af6b-817bf4d64ee1')!;
const now = new Date(2026, 11, 19, 14, 20);
let dir: string;
let db: Db;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'shixi-review-r1-')); db = openDatabase(join(dir, 'test.db')); seedDemo(db, now); });
afterEach(() => { closeDatabase(db); rmSync(dir, { recursive: true, force: true }); });
function active(s: ReviewSessionSnapshot) { if (s.phase !== 'active') throw new Error('not active'); return s; }

describe('P2-09 first review defects', () => {
  it('B-FX-05 RV-DONE 明天到期 leaves waiting cards out', () => {
    const all = db.select().from(cards).all().filter((c) => c.status === 'adopted' && c.deletedAt === null);
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrowStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
    const tomorrowEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 2);
    const dueTomorrow = (card: { due: string | null; markedAt: string | null }) => {
      if (card.markedAt !== null || !card.due) return false;
      const time = new Date(card.due).getTime();
      return time >= tomorrowStart.getTime() && time < tomorrowEnd.getTime();
    };
    const target = all.find((card) => dueTomorrow(card))!;
    const first = getReviewQueue(now, db).queue[0]!;
    const keep = new Set([first.id, target.id]);
    db.update(cards).set({ pausedAt: now.toISOString() }).where(notInArray(cards.id, [...keep])).run();
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, target.id)).run();
    const rows = db.select().from(cards).all().filter((card) => card.status === 'adopted');
    const expected = rows.filter((card) => card.markedAt === null && card.due !== null &&
      new Date(card.due).getTime() >= tomorrowStart.getTime() && new Date(card.due).getTime() < tomorrowEnd.getTime()).length;
    const initial = active(openReviewSession(browser, now, db));
    const done = rateReviewStep(browser, initial.step, 3, now, db);
    expect(done.phase).toBe('done');
    if (done.phase !== 'done') throw new Error('missing done');
    expect(done.done.tomorrow).toBe(expected);
  });

  it('B-FX-05 waiting cards leave td-sub, forecast, settings numbers and next batch out', () => {
    const all = db.select().from(cards).all().filter((c) => c.status === 'adopted' && c.deletedAt === null);
    const reviewCard = all.find((c) => (c.state ?? 0) > 0 && c.pausedAt === null && c.markedAt === null && c.due !== null && new Date(c.due).getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime())!;
    const newCard = all.find((c) => (c.state ?? 0) === 0 && c.pausedAt === null && c.markedAt === null)!;
    const tomorrowTarget = all.find((c) => c.id !== reviewCard.id && c.id !== newCard.id && c.markedAt === null && c.due !== null && new Date(c.due).getTime() >= new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() && new Date(c.due).getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2).getTime())!;
    const beforeToday = getTodayView(now, db);
    const beforeSettings = getSettingsView(now, db);
    const beforeBatch = getReviewQueue(now, db).nextDue;
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, reviewCard.id)).run();
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, newCard.id)).run();
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, tomorrowTarget.id)).run();
    const afterToday = getTodayView(now, db);
    const afterSettings = getSettingsView(now, db);
    const afterBatch = getReviewQueue(now, db).nextDue;
    expect(afterToday.reviewDue).toBe(beforeToday.reviewDue - 1);
    expect(afterToday.newToday).toBe(beforeToday.newToday - 1);
    expect(afterToday.dueTomorrow).toBe(beforeToday.dueTomorrow - 1);
    expect(afterToday.forecast[1]).toBe(beforeToday.forecast[1]! - 1);
    expect(afterSettings.today.reviewDue).toBe(beforeSettings.today.reviewDue - 1);
    expect(afterSettings.today.eligibleNew).toBe(beforeSettings.today.eligibleNew - 1);
    expect(afterBatch).toBe(beforeBatch - 1);
    expect(getDue(now, db)).toBe(beforeToday.due - 2);
  });

  it('D-01 B-FX-29 deleting an already handled card returns gone without writing', () => {
    const first = getReviewQueue(now, db).queue[0]!;
    const second = getReviewQueue(now, db).queue[1]!;
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, first.id)).run();
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, second.id)).run();
    expect(handleMarkedCard(first.id, 'back', now, db).outcome).toBe('done');
    expect(handleMarkedCard(first.id, 'deleted', now, db).outcome).toBe('gone');
    expect(getCard(first.id, db)?.deletedAt).toBeNull();
    expect(handleMarkedCard(second.id, 'paused', now, db).outcome).toBe('done');
    expect(handleMarkedCard(second.id, 'deleted', now, db).outcome).toBe('gone');
    expect(getCard(second.id, db)?.deletedAt).toBeNull();
    const third = getReviewQueue(now, db).queue[0]!;
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, third.id)).run();
    expect(handleMarkedCard(third.id, 'deleted', now, db).outcome).toBe('done');
    expect(handleMarkedCard(third.id, 'deleted', now, db).outcome).toBe('done');
    expect(handleMarkedCard('missing-id', 'deleted', now, db).outcome).toBe('done');
  });

  it('defect1 handleMarkedCard rejects an unknown how without writing', () => {
    const first = getReviewQueue(now, db).queue[0]!;
    db.update(cards).set({ markedAt: now.toISOString() }).where(eq(cards.id, first.id)).run();
    const before = db.$client.prepare('select paused_at, marked_at, deleted_at from cards where id = ?').get(first.id);
    expect(() => handleMarkedCard(first.id, 'bogus' as never, now, db)).toThrow();
    expect(db.$client.prepare('select paused_at, marked_at, deleted_at from cards where id = ?').get(first.id)).toEqual(before);
  });

  it('B-FX-55 waiting follow-up keeps generated, paused follow-up stays idle', () => {
    const queue = getReviewQueue(now, db).queue;
    const sourceCard = queue.find((card) => card.followups.length > 0)!;
    const question = sourceCard.followups[0]!;
    const row = getCard(sourceCard.id, db)!;
    const followup = insertFollowupDraft(row.sourceId, {
      q: 'Follow-up question', one: 'Follow-up answer', pts: [], deep: '', followups: [], difficulty: 1, kind: 'qa',
      quote: '', quoteBefore: '', quoteAfter: '', quoteVerified: false, where: { kind: 'section', n: 1, title: 'Sec' },
      lessonSectionId: row.lessonSectionId, followupKey: followupKey(row.id, question),
    }, db);
    db.update(cards).set({ status: 'adopted', adoptedAt: now.toISOString(), pausedAt: now.toISOString() }).where(eq(cards.id, followup.id)).run();
    expect(getReviewQueue(now, db).queue.find((card) => card.id === row.id)?.followupStates?.[0]?.state).toBe('idle');
    db.update(cards).set({ pausedAt: null, markedAt: now.toISOString() }).where(eq(cards.id, followup.id)).run();
    const waitingLesson = getLessonView(row.sourceId, 'read', db)!;
    const waitingCard = waitingLesson.sections.flatMap((s) => s.cards).find((card) => card.id === row.id)!;
    expect(waitingCard.followupStates?.[0]?.state).toBe('generated');
    expect(getReviewQueue(now, db).queue.find((card) => card.id === row.id)?.followupStates?.[0]?.state).toBe('generated');
  });

  it('HANDOFF 4 undo matrix: 4 ratings x due/new/again-after-forgot restores nine fields and reviews', () => {
    const fieldsQuery = 'select due, stability, difficulty_fsrs, elapsed_days, scheduled_days, learning_steps, reps, lapses, state, last_review from cards where id = ?';
    const reviewsQuery = 'select id, rating, reviewed_at, state, due, stability, difficulty, elapsed_days, last_elapsed_days, scheduled_days, review from reviews where card_id = ? order by rowid';
    const fresh = () => {
      closeDatabase(db);
      rmSync(dir, { recursive: true, force: true });
      dir = mkdtempSync(join(tmpdir(), 'shixi-review-matrix-'));
      db = openDatabase(join(dir, 'test.db'));
      seedDemo(db, now);
    };
    for (const kind of ['due', 'new', 'forgot'] as const) {
      for (const rating of [1, 2, 3, 4] as const) {
        fresh();
        const queue = getReviewQueue(now, db).queue;
        const rows = db.select().from(cards).all();
        const rowOf = (id: string) => rows.find((r) => r.id === id)!;
        let x: typeof queue[number];
        let y: typeof queue[number] | null = null;
        if (kind === 'due') x = queue.find((item) => { const st = rowOf(item.id).state ?? 0; return st >= 1 && st <= 3 && item.id; })!;
        else if (kind === 'new') x = queue.find((item) => (rowOf(item.id).state ?? 0) === 0)!;
        else { x = queue[0]!; y = queue[1]!; }
        expect(x).toBeTruthy();
        const keep = new Set([x.id, ...(y ? [y.id] : [])]);
        db.update(cards).set({ pausedAt: now.toISOString() }).where(notInArray(cards.id, [...keep])).run();
        let initial = active(openReviewSession(browser, now, db));
        if (kind === 'forgot') {
          rateReviewStep(browser, initial.step, 1, now, db);
          const afterForget = active(openReviewSession(browser, now, db));
          expect(afterForget.card.id).toBe(y!.id);
          rateReviewStep(browser, afterForget.step, 3, now, db);
          initial = active(openReviewSession(browser, now, db));
          expect(initial.card.id).toBe(x.id);
        }
        const beforeFields = db.$client.prepare(fieldsQuery).get(x.id);
        const beforeReviews = db.$client.prepare(reviewsQuery).all(x.id);
        const rated = rateReviewStep(browser, initial.step, rating, now, db);
        expect(rated.last).toMatchObject({ kind: 'rated', cardId: x.id });
        const undone = undoReviewStep(browser, { id: rated.last!.id, day: rated.last!.day }, now, db);
        expect(undone.outcome).toBe('undone');
        expect(undone.snapshot).toMatchObject({ phase: 'active', card: { id: x.id } });
        expect(db.$client.prepare(fieldsQuery).get(x.id)).toEqual(beforeFields);
        expect(db.$client.prepare(reviewsQuery).all(x.id)).toEqual(beforeReviews);
        const session = db.$client.prepare('select queue, cursor from review_sessions where browser_digest = ?').get(browser) as { queue: string; cursor: number };
        const q = JSON.parse(session.queue) as string[];
        const suffix = q.slice(session.cursor);
        expect(suffix.filter((id) => id === x.id).length).toBe(1);
        expect(suffix[0]).toBe(x.id);
      }
    }
  }, 30000);
});
