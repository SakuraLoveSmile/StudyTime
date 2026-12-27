'use server';

import { and, eq } from 'drizzle-orm';
import { nowIso } from '@/lib/db/client';
import { getDb } from '@/lib/db/client';
import { cards, sources } from '@/lib/db/schema';
import { getSourceText, updatePendingDraft } from '@/lib/db/repo';
import { normalizeDraft } from '@/lib/derive/draft-edit';
import { findQuote } from '@/lib/ingest/normalize';
import { newCardFields } from '@/lib/srs/scheduler';
import type { DraftEditValues, DraftRow } from '@/lib/view/types';

function draftRow(card: typeof cards.$inferSelect): DraftRow {
  return {
    id: card.id,
    q: card.q,
    a: card.one,
    one: card.one,
    pts: card.pts,
    deep: card.deep,
    quote: card.quote,
    verified: card.quoteVerified,
    followup: card.followupKey !== null,
  };
}

/** Recheck a quote against the stored source text; no model call. */
export async function validateDraftQuote(sourceId: string, quote: string): Promise<boolean> {
  const text = getSourceText(sourceId);
  return !!text && findQuote(text.text, quote).verified;
}

/** Save one pending draft; returns the updated row for in-place UI updates. */
export async function saveDraft(sourceId: string, cardId: string, values: DraftEditValues): Promise<DraftRow> {
  const normalized = normalizeDraft(values);
  if (!normalized) throw new Error('invalid draft');
  const text = getSourceText(sourceId);
  if (!text) throw new Error('source text not found');
  const quoteVerified = findQuote(text.text, normalized.quote).verified;
  const updated = updatePendingDraft(sourceId, cardId, {
    ...normalized,
    quoteVerified,
    editedAt: nowIso(),
  });
  if (!updated) throw new Error('pending draft not found');
  return draftRow(updated);
}

/** B-09/B-24: checked pending drafts the page listed become new cards, the other listed ones are discarded;
 * drafts that arrived after the page listed them are left pending. */
export async function adoptDrafts(sourceId: string, checkedIds: string[], listedIds: string[]): Promise<{ href: string }> {
  const db = getDb();
  const now = new Date();
  db.transaction((tx) => {
    const source = tx.select().from(sources).where(eq(sources.id, sourceId)).get();
    if (!source) throw new Error('source not found');
    if (source.status === 'ready') return;

    const pending = tx
      .select()
      .from(cards)
      .where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending')))
      .all();
    const checked = new Set(checkedIds);
    const listed = new Set(listedIds);
    let remaining = 0;
    for (const card of pending) {
      if (!listed.has(card.id)) {
        remaining += 1;
        continue;
      }
      if (checked.has(card.id)) {
        tx.update(cards)
          .set({ ...newCardFields(now), status: 'adopted', adoptedAt: now.toISOString() })
          .where(eq(cards.id, card.id))
          .run();
      } else {
        tx.update(cards).set({ status: 'discarded' }).where(eq(cards.id, card.id)).run();
      }
    }
    tx.update(sources)
      .set({ status: remaining > 0 ? 'review' : 'ready', failReason: null, progress: 100 })
      .where(eq(sources.id, sourceId))
      .run();
  });
  return { href: `/lesson/${sourceId}` };
}