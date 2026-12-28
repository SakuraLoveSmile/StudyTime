import { eq } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import {
  getCard,
  getSource,
  getSourceText,
  saveOwnCard,
  setCardMarked,
  setCardPaused,
  softDeleteCard,
  updateAdoptedCard,
} from '@/lib/db/repo';
import { lessonSections, sourceSections } from '@/lib/db/schema';
import { normalizeCard } from '@/lib/derive/draft-edit';
import { findQuote, quoteContext } from '@/lib/ingest/normalize';
import { getDue } from '@/lib/view/live';
import type { DraftEditValues } from '@/lib/view/types';
import { requeueCard } from './review-resume';
import type { HandleHow, HandleOutcome, OwnCardInput } from './review-session-types';

export class GoneError extends Error {
  constructor(readonly what: 'card' | 'section' | 'source') {
    super(`gone: ${what}`);
    this.name = 'GoneError';
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HANDLE_HOWS: readonly HandleHow[] = ['back', 'paused', 'deleted'];

export function handleMarkedCard(
  cardId: string,
  how: HandleHow,
  now = new Date(),
  db = getDb(),
): HandleOutcome {
  if (typeof cardId !== 'string' || cardId.trim().length === 0 || !HANDLE_HOWS.includes(how)) {
    throw new Error('invalid card handle');
  }
  return db.$client.transaction((): HandleOutcome => {
    const card = getCard(cardId, db);
    if (how === 'deleted') {
      if (!card || card.deletedAt !== null) return { outcome: 'done', due: getDue(now, db) };
      if (card.status !== 'adopted') return { outcome: 'gone', due: getDue(now, db) };
      if (card.markedAt === null || card.pausedAt !== null) {
        return { outcome: 'gone', due: getDue(now, db) };
      }
      softDeleteCard(card.sourceId, cardId, db);
      return { outcome: 'done', due: getDue(now, db) };
    }
    const usable = !!card && card.status === 'adopted' && card.deletedAt === null;
    if (!usable) return { outcome: 'gone', due: getDue(now, db) };
    if (how === 'back') {
      if (card.pausedAt !== null) return { outcome: 'gone', due: getDue(now, db) };
      if (card.markedAt !== null) {
        setCardMarked(cardId, null, db);
        requeueCard(db, cardId, now);
      }
      return { outcome: 'done', due: getDue(now, db) };
    }
    if (card.pausedAt !== null) return { outcome: 'done', due: getDue(now, db) };
    if (card.markedAt === null) return { outcome: 'gone', due: getDue(now, db) };
    setCardPaused(cardId, true, db);
    return { outcome: 'done', due: getDue(now, db) };
  }).immediate();
}

export function editAdoptedCard(
  cardId: string,
  values: DraftEditValues,
  now = new Date(),
  db = getDb(),
): HandleOutcome {
  return db.$client.transaction((): HandleOutcome => {
    const card = getCard(cardId, db);
    if (!card || card.status !== 'adopted' || card.deletedAt !== null) throw new GoneError('card');
    const needsQuote = card.kind !== 'own';
    const normalized = normalizeCard(
      values,
      { q: card.q, one: card.one, pts: card.pts, deep: card.deep, quote: card.quote },
      needsQuote,
    );
    if (!normalized) throw new Error('invalid card values');
    const wasWaiting = card.markedAt !== null && card.pausedAt === null;
    let before = card.quoteBefore;
    let after = card.quoteAfter;
    let verified = card.quoteVerified;
    if (needsQuote && normalized.quote !== card.quote) {
      const text = getSourceText(card.sourceId, db);
      const match = text ? findQuote(text.text, normalized.quote) : { verified: false, start: -1, end: -1 };
      verified = match.verified;
      if (verified && text) {
        const starts = db
          .select({ start: sourceSections.start })
          .from(sourceSections)
          .where(eq(sourceSections.sourceId, card.sourceId))
          .all()
          .map((row) => row.start);
        const context = quoteContext(text.text, match.start, match.end, { sectionStarts: starts });
        before = context.before;
        after = context.after;
      } else {
        before = '';
        after = '';
      }
    }
    const updated = updateAdoptedCard(cardId, {
      q: normalized.q,
      one: normalized.one,
      pts: normalized.pts,
      deep: normalized.deep,
      quote: needsQuote ? normalized.quote : card.quote,
      quoteBefore: before,
      quoteAfter: after,
      quoteVerified: verified,
      editedAt: now.toISOString(),
    }, db);
    if (!updated) throw new GoneError('card');
    if (wasWaiting) requeueCard(db, cardId, now);
    return { outcome: wasWaiting ? 'done' : 'gone', due: getDue(now, db) };
  }).immediate();
}

export function writeOwnCard(input: OwnCardInput, now = new Date(), db = getDb()): ReturnType<typeof saveOwnCard> {
  if (!input || typeof input.id !== 'string' || !UUID.test(input.id)) throw new Error('invalid card id');
  const normalized = normalizeCard(input.values, null, false);
  if (!normalized) throw new Error('invalid card values');
  return db.$client.transaction(() => {
    const source = getSource(input.sourceId, db);
    if (!source) throw new GoneError('source');
    const section = db
      .select()
      .from(lessonSections)
      .where(eq(lessonSections.id, input.sectionId))
      .get();
    if (!section || section.sourceId !== input.sourceId) throw new GoneError('section');
    const existing = getCard(input.id, db);
    if (existing && (existing.kind !== 'own' || existing.deletedAt !== null || existing.sourceId !== input.sourceId)) {
      throw new Error('card id belongs to another card');
    }
    return saveOwnCard({
      id: input.id,
      sourceId: input.sourceId,
      lessonSectionId: section.id,
      where: { n: section.idx, title: section.title },
      q: normalized.q,
      one: normalized.one,
      pts: normalized.pts,
      deep: normalized.deep,
      now,
    }, db);
  }).immediate();
}
