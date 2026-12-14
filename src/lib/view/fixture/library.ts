import type { LibraryView } from '../types';
import { data, deckSummary, sourceSummary } from './data';

export function libraryFixture(state: string): LibraryView {
  const groups = state === 'library-empty' ? [] : data.library.map(group => ({
    deck: deckSummary(data.decks.find(deck => deck.name === group.deck)!),
    sources: group.items.map(sourceSummary),
  }));
  return { decks: data.decks.map(deckSummary), groups, sourceCount: groups.reduce((sum, group) => sum + group.sources.length, 0) };
}
