import { expect, it } from 'vitest';
import { fixtureView } from '@/lib/view/fixture';
import { libraryGroups, librarySubtitle } from './library';

it('S-16 S-17 omits empty decks, keeps deck order and sorts sources newest first', () => {
  const view = fixtureView('library').library!;
  const group = view.groups[1];
  const data = { ...view, groups: [view.groups[0], { ...group, sources: [] }, { ...group, sources: group.sources.toReversed() }] };
  const groups = libraryGroups(data);
  const subtitle = librarySubtitle(data);
  expect(groups.map(g => g.deck)).toEqual([view.groups[0].deck.id, group.deck.id]);
  expect(groups[1].rows.map(row => row.id)).toEqual(group.sources.map(row => row.id));
  expect(subtitle).toBe('7 份资料 · 2 个主题');
  expect(libraryGroups(fixtureView('library-empty').library!)).toEqual([]);
});
