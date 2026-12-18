import type { SearchHit, SearchSourceKind, SearchSourceOption } from './types';

export interface SourceLabelFormat {
  kindLabel: (kind: SearchSourceKind) => string;
  importedLabel: (iso: string) => string;
  duplicateLabel: (title: string, kind: string, imported: string) => string;
  suffixLabel: (label: string, index: number) => string;
}

interface FacetEntry {
  sourceId: string;
  sourceTitle: string;
  sourceKind: SearchSourceKind;
  sourceImportedAt: string;
  count: number;
}

/**
 * Derive source options from committed results: first-occurrence order, counted by stable
 * source ID. Duplicate titles are disambiguated only within the current options.
 */
export function buildSourceOptions(
  hits: readonly SearchHit[],
  format: SourceLabelFormat,
): SearchSourceOption[] {
  const entries = new Map<string, FacetEntry>();
  for (const hit of hits) {
    const existing = entries.get(hit.sourceId);
    if (existing) {
      existing.count += 1;
      continue;
    }
    entries.set(hit.sourceId, {
      sourceId: hit.sourceId,
      sourceTitle: hit.sourceTitle,
      sourceKind: hit.sourceKind,
      sourceImportedAt: hit.sourceImportedAt,
      count: 1,
    });
  }
  const list = [...entries.values()];
  const titleCounts = new Map<string, number>();
  for (const entry of list) {
    titleCounts.set(entry.sourceTitle, (titleCounts.get(entry.sourceTitle) ?? 0) + 1);
  }
  const labels = list.map((entry) => {
    const duplicate = (titleCounts.get(entry.sourceTitle) ?? 0) > 1;
    const base = duplicate
      ? format.duplicateLabel(
        entry.sourceTitle,
        format.kindLabel(entry.sourceKind),
        format.importedLabel(entry.sourceImportedAt),
      )
      : entry.sourceTitle;
    return { entry, base, duplicate };
  });
  const colliding = new Map<string, { entry: FacetEntry; base: string; duplicate: boolean }[]>();
  for (const item of labels) {
    if (!item.duplicate) continue;
    const group = colliding.get(item.base) ?? [];
    group.push(item);
    colliding.set(item.base, group);
  }
  for (const group of colliding.values()) {
    if (group.length <= 1) continue;
    group.sort((a, b) => (a.entry.sourceId < b.entry.sourceId ? -1 : a.entry.sourceId > b.entry.sourceId ? 1 : 0));
    group.forEach((item, index) => {
      item.base = format.suffixLabel(item.base, index + 1);
    });
  }
  return labels.map((item) => ({ sourceId: item.entry.sourceId, label: item.base, count: item.entry.count }));
}
