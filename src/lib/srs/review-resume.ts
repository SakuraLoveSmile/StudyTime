import { randomUUID } from 'node:crypto';
import { eq, lt } from 'drizzle-orm';
import { getDb, type Db } from '@/lib/db/client';
import { getSettings } from '@/lib/db/repo';
import { cards, reviews, reviewSessions } from '@/lib/db/schema';
import { getReviewQueue } from '@/lib/view/live';
import { isReviewable, persistRating, requireRating } from './rating';
import { dueCounts, localDayKey } from './stats';
import type { ReviewPageSnapshot, ReviewSessionSnapshot, ReviewStep } from './review-session-types';

type Session = typeof reviewSessions.$inferSelect;
type QueueView = ReturnType<typeof getReviewQueue>;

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
    },
  }).run();
}

function empty(view: QueueView): ReviewSessionSnapshot {
  return { phase: 'empty', nextDue: view.nextDue };
}

function snapshot(db: Db, session: Session, view: QueueView, now: Date, showDone: boolean): ReviewSessionSnapshot {
  const card = view.queue[0];
  if (!card) {
    if (!showDone || session.firstRatings.length === 0) return empty(view);
    // The completion card uses the original all-adopted forecast. The
    // reopened empty state still uses the filtered queue's separate forecast.
    const allCards = db.select().from(cards).all();
    const allReviews = db.select({ cardId: reviews.cardId, reviewedAt: reviews.reviewedAt }).from(reviews).all();
    const { dueTomorrow } = dueCounts(allCards, allReviews, now, getSettings(db).dailyNewLimit);
    return { phase: 'done', done: {
      count: session.firstRatings.length,
      good: session.firstRatings.filter(([, rating]) => rating >= 3).length,
      tomorrow: dueTomorrow,
    } };
  }
  return {
    phase: 'active',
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
  if (view.queue.length === 0) return empty(view);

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

function reconcileStaleStep(db: Db, session: Session, now: Date): ReviewSessionSnapshot {
  if (session.cursor === session.queue.length) return resume(db, session, now, true);
  const current = resume(db, session, now, false);
  if (current.phase === 'active') return current;
  return startDueRound(db, session.browserDigest, now);
}

export function previewReviewSession(now = new Date(), db = getDb()): ReviewPageSnapshot {
  const view = getReviewQueue(now, db);
  const card = view.queue[0];
  if (!card) return empty(view);
  return {
    phase: 'boot',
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
    persistRating(db, card, rating, now, getSettings(db).maxIntervalDays);

    const isFirst = !session.firstRatings.some(([id]) => id === card.id);
    const advanced: Session = {
      ...session,
      cursor: session.cursor + 1,
      revision: session.revision + 1,
      firstRatings: isFirst ? [...session.firstRatings, [card.id, rating]] : session.firstRatings,
      queue: isFirst && rating === 1 ? [...session.queue, card.id] : session.queue,
    };
    save(db, advanced);
    return resume(db, advanced, now, true);
  }).immediate();
}
