import { randomUUID } from 'node:crypto';
import { desc, eq, lt, sql } from 'drizzle-orm';
import { getDb, type Db } from '@/lib/db/client';
import { getCard, getSettings, setCardMarked } from '@/lib/db/repo';
import { cards, reviews, reviewSessions } from '@/lib/db/schema';
import { getMarkedCards, getReviewQueue } from '@/lib/view/live';
import { isReviewable, persistRating, requireRating, restoreRating, scheduleBefore } from './rating';
import { dueCounts, localDayKey } from './stats';
import type {
  LastStep,
  ReviewPageSnapshot,
  ReviewSessionSnapshot,
  ReviewStep,
  ReviewUndoResult,
  ReviewUndoTarget,
  ScheduleBefore,
} from './review-session-types';

type Session = typeof reviewSessions.$inferSelect;
type QueueView = ReturnType<typeof getReviewQueue>;

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

function isCanonicalDay(day: unknown): day is string {
  if (typeof day !== 'string' || !DAY_KEY.test(day)) return false;
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

function load(db: Db, browserDigest: string): Session | undefined {
  return db.select().from(reviewSessions).where(eq(reviewSessions.browserDigest, browserDigest)).get();
}

function save(db: Db, session: Session) {
  db.insert(reviewSessions).values(session).onConflictDoUpdate({
    target: reviewSessions.browserDigest,
    set: {
      sessionId: session.sessionId,
      day: session.day,
      queue: session.queue,
      cursor: session.cursor,
      revision: session.revision,
      firstRatings: session.firstRatings,
      lastStep: session.lastStep ?? null,
    },
  }).run();
}

function empty(db: Db, view: QueueView): ReviewSessionSnapshot {
  return { phase: 'empty', due: view.due, nextDue: view.nextDue, marked: getMarkedCards(db), last: null };
}

/** What the page gets as last: null whenever the step cannot be undone any more. */
function lastFor(db: Db, session: Session, now: Date): LastStep | null {
  const stored = session.lastStep;
  if (!stored || stored.kind === 'undone') return null;
  if (session.day !== localDayKey(now)) return null;
  const card = getCard(stored.cardId, db);
  if (stored.kind === 'rated') {
    if (!isReviewable(card)) return null;
    const newest = db
      .select({ id: reviews.id })
      .from(reviews)
      .where(eq(reviews.cardId, stored.cardId))
      .orderBy(desc(sql`reviews.rowid`))
      .get();
    if (!newest || newest.id !== stored.id) return null;
    return { kind: 'rated', id: stored.id, day: session.day, cardId: stored.cardId, rating: stored.rating };
  }
  if (!card || card.status !== 'adopted' || card.deletedAt !== null || card.pausedAt !== null) return null;
  if (card.markedAt !== stored.markedAt) return null;
  return { kind: 'marked', id: stored.id, day: session.day, cardId: stored.cardId };
}

function snapshot(db: Db, session: Session, view: QueueView, now: Date, showDone: boolean): ReviewSessionSnapshot {
  const card = view.queue[0];
  const last = lastFor(db, session, now);
  if (!card) {
    if (showDone && session.firstRatings.length > 0) {
      // The completion card uses the original all-adopted forecast. The
      // reopened empty state still uses the filtered queue's separate forecast.
      const allCards = db.select().from(cards).all().filter((card) => card.markedAt === null);
      const allReviews = db.select({ cardId: reviews.cardId, reviewedAt: reviews.reviewedAt }).from(reviews).all();
      const { dueTomorrow } = dueCounts(allCards, allReviews, now, getSettings(db).dailyNewLimit);
      return {
        phase: 'done',
        due: view.due,
        last,
        done: {
          count: session.firstRatings.length,
          good: session.firstRatings.filter(([, rating]) => rating >= 3).length,
          tomorrow: dueTomorrow,
        },
        marked: getMarkedCards(db),
      };
    }
    return { phase: 'empty', due: view.due, nextDue: view.nextDue, marked: getMarkedCards(db), last };
  }
  return {
    phase: 'active',
    due: view.due,
    last,
    step: { sessionId: session.sessionId, revision: session.revision, cardId: card.id },
    card,
    fields: view.srs[card.id]!,
    maxIntervalDays: getSettings(db).maxIntervalDays,
    index: session.cursor + 1,
    total: session.queue.length,
  };
}

function resume(db: Db, session: Session, now: Date, showDone: boolean): ReviewSessionSnapshot {
  const remaining = session.queue.slice(session.cursor);
  const view = getReviewQueue(now, db, remaining);
  // Keep the completed prefix (even if its cards were since removed). Only
  // prune non-reviewable occurrences from the still-unanswered suffix.
  if (view.queue.length !== remaining.length) {
    session = {
      ...session,
      queue: [...session.queue.slice(0, session.cursor), ...view.queue.map((card) => card.id)],
      // Removing an entry later in the queue does not supersede the current
      // rating step. Only a different (or absent) front invalidates that token.
      revision: session.revision + Number(remaining[0] !== view.queue[0]?.id),
    };
    save(db, session);
  }
  return snapshot(db, session, view, now, showDone);
}

function startDueRound(db: Db, browserDigest: string, now: Date): ReviewSessionSnapshot {
  const day = localDayKey(now);
  // Today uses the same server-local day boundary as the scheduling stats.
  // Superseded rounds never get resumed. A completed round can start anew if
  // more cards are now due, otherwise the existing empty state is shown.
  db.delete(reviewSessions).where(lt(reviewSessions.day, day)).run();
  const view = getReviewQueue(now, db);
  if (view.queue.length === 0) return empty(db, view);

  const initial: Session = {
    browserDigest,
    sessionId: randomUUID(),
    day,
    queue: view.queue.map((card) => card.id),
    cursor: 0,
    revision: 0,
    firstRatings: [],
    lastStep: null,
  };
  save(db, initial);
  return snapshot(db, initial, view, now, false);
}

function resumeOrStart(db: Db, browserDigest: string, now: Date): ReviewSessionSnapshot {
  const session = load(db, browserDigest);
  if (session?.day === localDayKey(now) && session.cursor < session.queue.length) {
    // If pruning exhausted an unfinished round, use the current due rules in
    // this same request (e.g. a formerly paused card may now be available).
    const resumed = resume(db, session, now, false);
    if (resumed.phase === 'active') return resumed;
  }
  return startDueRound(db, browserDigest, now);
}

/** A refused undo shows the round the server has now (SPEC §5.4.4): the card, the completion
 * card with its statistics and a still valid undo entry, never a fresh round. */
function currentRound(db: Db, browserDigest: string, now: Date): ReviewSessionSnapshot {
  const session = load(db, browserDigest);
  if (session?.day === localDayKey(now)) return resume(db, session, now, true);
  return resumeOrStart(db, browserDigest, now);
}

function reconcileStaleStep(db: Db, session: Session, now: Date): ReviewSessionSnapshot {
  if (session.cursor === session.queue.length) return resume(db, session, now, true);
  const current = resume(db, session, now, false);
  if (current.phase === 'active') return current;
  return startDueRound(db, session.browserDigest, now);
}

export function previewReviewSession(now = new Date(), db = getDb()): ReviewPageSnapshot {
  const view = getReviewQueue(now, db);
  const card = view.queue[0];
  if (!card) return { phase: 'empty', due: view.due, nextDue: view.nextDue, marked: getMarkedCards(db), last: null };
  return {
    phase: 'boot',
    due: view.due,
    last: null,
    card,
    fields: view.srs[card.id]!,
    maxIntervalDays: getSettings(db).maxIntervalDays,
    index: 1,
    total: view.queue.length,
  };
}

export function openReviewSession(browserDigest: string, now = new Date(), db = getDb()): ReviewSessionSnapshot {
  return db.$client.transaction(() => resumeOrStart(db, browserDigest, now)).immediate();
}

export function rateReviewStep(
  browserDigest: string,
  step: ReviewStep,
  value: number,
  now = new Date(),
  db = getDb(),
): ReviewSessionSnapshot {
  const rating = requireRating(value);
  if (!step || typeof step.sessionId !== 'string' || typeof step.cardId !== 'string' ||
      !Number.isSafeInteger(step.revision) || step.revision < 0) throw new Error('invalid review step');
  return db.$client.transaction(() => {
    const session = load(db, browserDigest);
    if (!session || session.day !== localDayKey(now)) return resumeOrStart(db, browserDigest, now);
    if (session.sessionId !== step.sessionId || session.revision !== step.revision ||
        session.queue[session.cursor] !== step.cardId) return reconcileStaleStep(db, session, now);

    const card = db.select().from(cards).where(eq(cards.id, step.cardId)).get();
    if (!isReviewable(card)) return reconcileStaleStep(db, session, now);
    const before: ScheduleBefore = scheduleBefore(card);
    const reviewId = persistRating(db, card, rating, now, getSettings(db).maxIntervalDays);

    const isFirst = !session.firstRatings.some(([id]) => id === card.id);
    const requeued = isFirst && rating === 1;
    const advanced: Session = {
      ...session,
      cursor: session.cursor + 1,
      revision: session.revision + 1,
      firstRatings: isFirst ? [...session.firstRatings, [card.id, rating]] : session.firstRatings,
      queue: requeued ? [...session.queue, card.id] : session.queue,
      lastStep: { kind: 'rated', id: reviewId, cardId: card.id, rating, first: isFirst, requeued, before },
    };
    save(db, advanced);
    return resume(db, advanced, now, true);
  }).immediate();
}

export function markReviewStep(
  browserDigest: string,
  step: ReviewStep,
  now = new Date(),
  db = getDb(),
): ReviewSessionSnapshot {
  if (!step || typeof step.sessionId !== 'string' || typeof step.cardId !== 'string' ||
      !Number.isSafeInteger(step.revision) || step.revision < 0) throw new Error('invalid review step');
  return db.$client.transaction(() => {
    const session = load(db, browserDigest);
    if (!session || session.day !== localDayKey(now)) return resumeOrStart(db, browserDigest, now);
    if (session.sessionId !== step.sessionId || session.revision !== step.revision ||
        session.queue[session.cursor] !== step.cardId) return reconcileStaleStep(db, session, now);

    const card = getCard(step.cardId, db);
    if (!isReviewable(card)) return reconcileStaleStep(db, session, now);
    const markedAt = now.toISOString();
    setCardMarked(card.id, markedAt, db);
    const queue = [...session.queue.slice(0, session.cursor), ...session.queue.slice(session.cursor + 1)];
    const advanced: Session = {
      ...session,
      queue,
      revision: session.revision + 1,
      lastStep: { kind: 'marked', id: randomUUID(), cardId: card.id, markedAt },
    };
    save(db, advanced);
    return resume(db, advanced, now, true);
  }).immediate();
}

export function undoReviewStep(
  browserDigest: string,
  target: ReviewUndoTarget,
  now = new Date(),
  db = getDb(),
): ReviewUndoResult {
  if (!target || typeof target.id !== 'string' || target.id.length === 0 || !isCanonicalDay(target.day)) {
    throw new Error('invalid undo target');
  }
  return db.$client.transaction((): ReviewUndoResult => {
    const today = localDayKey(now);
    if (target.day < today) {
      return { outcome: 'refused-day', snapshot: currentRound(db, browserDigest, now) };
    }
    if (target.day > today) {
      return { outcome: 'refused', snapshot: currentRound(db, browserDigest, now) };
    }
    const session = load(db, browserDigest);
    if (!session || session.day !== today) {
      return { outcome: 'refused', snapshot: currentRound(db, browserDigest, now) };
    }
    const stored = session.lastStep;
    if (!stored || stored.id !== target.id) {
      return { outcome: 'refused', snapshot: currentRound(db, browserDigest, now) };
    }
    if (stored.kind === 'undone' && stored.id === target.id) {
      return { outcome: 'undone', snapshot: currentRound(db, browserDigest, now) };
    }
    if (stored.kind === 'rated') {
      const card = getCard(stored.cardId, db);
      const newest = db
        .select({ id: reviews.id })
        .from(reviews)
        .where(eq(reviews.cardId, stored.cardId))
        .orderBy(desc(sql`reviews.rowid`))
        .get();
      if (!isReviewable(card) || !newest || newest.id !== stored.id) {
        save(db, { ...session, lastStep: null });
        return { outcome: 'refused', snapshot: currentRound(db, browserDigest, now) };
      }
      restoreRating(db, stored);
      const c = session.cursor;
      const queue = [
        ...session.queue.slice(0, c),
        ...session.queue.slice(c).filter((id) => id !== stored.cardId),
      ];
      const firstRatings = stored.first
        ? session.firstRatings.filter(([id]) => id !== stored.cardId)
        : session.firstRatings;
      const restored: Session = {
        ...session,
        queue,
        cursor: c - 1,
        firstRatings,
        revision: session.revision + 1,
        lastStep: { kind: 'undone', id: stored.id },
      };
      save(db, restored);
      return { outcome: 'undone', snapshot: resume(db, restored, now, true) };
    }
    if (stored.kind === 'marked') {
      const card = getCard(stored.cardId, db);
      if (!card || card.status !== 'adopted' || card.deletedAt !== null ||
          card.pausedAt !== null || card.markedAt !== stored.markedAt) {
        save(db, { ...session, lastStep: null });
        return { outcome: 'refused', snapshot: currentRound(db, browserDigest, now) };
      }
      setCardMarked(stored.cardId, null, db);
      const c = session.cursor;
      const prefix = session.queue.slice(0, c);
      const suffix = session.queue.slice(c).filter((id) => id !== stored.cardId);
      const queue = [...prefix, stored.cardId, ...suffix];
      const restored: Session = {
        ...session,
        queue,
        cursor: c,
        revision: session.revision + 1,
        lastStep: { kind: 'undone', id: stored.id },
      };
      save(db, restored);
      return { outcome: 'undone', snapshot: resume(db, restored, now, true) };
    }
    return { outcome: 'refused', snapshot: currentRound(db, browserDigest, now) };
  }).immediate();
}

/** IF-08: put a returned card at the end of every unfinished round of today. */
export function requeueCard(db: Db, cardId: string, now: Date): void {
  const queue = getReviewQueue(now, db).queue;
  if (!queue.some((card) => card.id === cardId)) return;
  const day = localDayKey(now);
  const sessions = db.select().from(reviewSessions).where(eq(reviewSessions.day, day)).all();
  for (const session of sessions) {
    if (session.cursor >= session.queue.length) continue;
    if (session.queue.slice(session.cursor).includes(cardId)) continue;
    db.update(reviewSessions)
      .set({ queue: [...session.queue, cardId] })
      .where(eq(reviewSessions.browserDigest, session.browserDigest))
      .run();
  }
}
