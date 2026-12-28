import { t } from '@/copy/zh-CN';
import { formatInt } from '@/lib/format/number';
import type { LibraryView, SourceStatus } from '@/lib/view/types';
import { libraryMeta, sourceHref, statusText } from './source';

export interface LibraryRow {
  id: string;
  deckId: string;
  title: string;
  cards: number;
  own?: number;
  state: SourceStatus;
  meta: string;
  status: string;
  href: string;
}

export interface LibraryGroupView {
  deck: string;
  meta: string;
  rows: LibraryRow[];
}

// SPEC §5.11: decks with at least one source, in creation order (FD13).
export function libraryGroups(view: LibraryView): LibraryGroupView[] {
  return view.groups
    .filter(group => group.sources.length > 0)
    .map(group => ({
      deck: group.deck.name,
      meta: t('library.group.meta', {
        count: formatInt(group.deck.cards),
        pct: Math.round(group.deck.mastery),
      }),
      rows: group.sources.toSorted((a, b) => b.importedOn.localeCompare(a.importedOn)).map(source => ({
        id: source.id,
        deckId: group.deck.id,
        title: source.title,
        cards: source.cards ?? 0,
        ...(source.own ? { own: source.own } : {}),
        state: source.status,
        meta: libraryMeta(source),
        status: statusText(source),
        href: sourceHref(source),
      })),
    }));
}

export function librarySubtitle(view: LibraryView): string {
  return t('library.sub', {
    sources: formatInt(view.sourceCount),
    decks: formatInt(view.groups.filter(group => group.sources.length > 0).length),
  });
}

export function hasSources(view: LibraryView): boolean {
  return view.sourceCount > 0;
}
