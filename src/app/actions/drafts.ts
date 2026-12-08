'use server';

import { and, eq } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { cards, sources } from '@/lib/db/schema';
import { newCardFields } from '@/lib/srs/scheduler';

/** B-09/B-24: checked pending drafts become new cards; unchecked are discarded. */
export async function adoptDrafts(sourceId: string, checkedIds: string[]): Promise<{ href: string }> {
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
    for (const card of pending) {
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
      .set({ status: 'ready', failReason: null, progress: 100 })
      .where(eq(sources.id, sourceId))
      .run();
  });
  return { href: `/lesson/${sourceId}` };
}