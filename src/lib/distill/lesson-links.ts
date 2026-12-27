import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '@/lib/db/client';
import { cards, lessonSections, sourceTexts } from '@/lib/db/schema';
import { normalizeText, normalizeWithMap, type NormalizedText } from '@/lib/ingest/normalize';

/** Position of a new card's quote in the source text; the card's own section is the anchor. */
export interface LessonAnchor {
  start: number;
  lessonSectionId: string;
  sectionIdx: number;
}

/** Pick the section of the nearest new-card anchor. A missing quote goes to the last section. */
export function pickLessonSectionId(
  start: number | null,
  anchors: LessonAnchor[],
  lastSectionId: string | null,
): string | null {
  if (start === null) return lastSectionId;
  let best: LessonAnchor | null = null;
  let bestDistance = Infinity;
  for (const anchor of anchors) {
    const distance = Math.abs(start - anchor.start);
    if (distance < bestDistance || (distance === bestDistance && best !== null && (
      anchor.start < best.start || (anchor.start === best.start && anchor.sectionIdx < best.sectionIdx)
    ))) {
      best = anchor;
      bestDistance = distance;
    }
  }
  return best?.lessonSectionId ?? lastSectionId;
}

/** Locate a quote in a source already normalized once per repair pass. */
function quoteStart(haystack: NormalizedText, quote: string): number | null {
  const needle = normalizeText(quote);
  if (!needle) return null;
  const at = haystack.text.indexOf(needle);
  return at < 0 ? null : haystack.starts[at]!;
}

/**
 * Reattach adopted cards whose lesson_section_id is null. Only that column is written.
 * Safe to call repeatedly: cards that already have a section are not touched.
 */
export function repairOrphanedLessonSections(db: Db, sourceId?: string): number {
  let updated = 0;
  db.transaction((tx) => {
    const scope = sourceId === undefined
      ? and(eq(cards.status, 'adopted'), isNull(cards.deletedAt), isNull(cards.lessonSectionId))
      : and(eq(cards.sourceId, sourceId), eq(cards.status, 'adopted'), isNull(cards.deletedAt), isNull(cards.lessonSectionId));
    const orphans = tx.select().from(cards).where(scope).all();
    if (orphans.length === 0) return;

    const bySource = new Map<string, typeof orphans>();
    for (const orphan of orphans) {
      const bucket = bySource.get(orphan.sourceId) ?? [];
      bucket.push(orphan);
      bySource.set(orphan.sourceId, bucket);
    }

    for (const [orphanSourceId, list] of bySource) {
      const sections = tx
        .select({ id: lessonSections.id, idx: lessonSections.idx })
        .from(lessonSections)
        .where(eq(lessonSections.sourceId, orphanSourceId))
        .orderBy(lessonSections.idx)
        .all();
      if (sections.length === 0) continue;
      const idxById = new Map(sections.map((section) => [section.id, section.idx]));
      const text = tx
        .select({ text: sourceTexts.text })
        .from(sourceTexts)
        .where(eq(sourceTexts.sourceId, orphanSourceId))
        .get()?.text ?? '';
      // One normalization of the source text per source; every quote lookup reuses it.
      const haystack = normalizeWithMap(text);
      const anchorCards = tx
        .select({ quote: cards.quote, lessonSectionId: cards.lessonSectionId })
        .from(cards)
        .where(and(eq(cards.sourceId, orphanSourceId), isNull(cards.deletedAt)))
        .all();
      const anchors: LessonAnchor[] = [];
      for (const anchor of anchorCards) {
        if (!anchor.lessonSectionId || !idxById.has(anchor.lessonSectionId)) continue;
        const start = quoteStart(haystack, anchor.quote);
        if (start === null) continue;
        anchors.push({ start, lessonSectionId: anchor.lessonSectionId, sectionIdx: idxById.get(anchor.lessonSectionId)! });
      }
      const lastSectionId = sections.at(-1)!.id;
      for (const orphan of list) {
        const sectionId = pickLessonSectionId(quoteStart(haystack, orphan.quote), anchors, lastSectionId);
        if (!sectionId) continue;
        const result = tx
          .update(cards)
          .set({ lessonSectionId: sectionId })
          .where(and(
            eq(cards.id, orphan.id),
            eq(cards.sourceId, orphanSourceId),
            eq(cards.status, 'adopted'),
            isNull(cards.deletedAt),
            isNull(cards.lessonSectionId),
          ))
          .run() as { changes: number };
        updated += result.changes;
      }
    }
  });
  return updated;
}
