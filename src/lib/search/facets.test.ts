import { describe, expect, it } from 'vitest';
import type { SearchHit } from './types';
import { buildSourceOptions } from './facets';

function hit(overrides: Partial<SearchHit> = {}): SearchHit {
  return {
    cardId: 'c1',
    sourceId: 's1',
    sourceTitle: 'Notes',
    sourceKind: 'web',
    sourceImportedAt: '2026-12-10T09:00:00.000Z',
    title: 'Title',
    excerpt: 'Excerpt',
    answerTab: 'one',
    ...overrides,
  };
}

const format = {
  kindLabel: (kind: string) => kind.toUpperCase(),
  importedLabel: (iso: string) => iso.slice(0, 10),
  duplicateLabel: (title: string, kind: string, imported: string) => `${title} / ${kind} / ${imported}`,
  suffixLabel: (label: string, index: number) => `${label} #${index}`,
};

describe('buildSourceOptions', () => {
  it('orders by first occurrence in result order and counts by stable source ID', () => {
    const options = buildSourceOptions([
      hit({ cardId: 'c1', sourceId: 's2', sourceTitle: 'Beta' }),
      hit({ cardId: 'c2', sourceId: 's1', sourceTitle: 'Alpha' }),
      hit({ cardId: 'c3', sourceId: 's2', sourceTitle: 'Beta' }),
    ], format);
    expect(options).toEqual([
      { sourceId: 's2', label: 'Beta', count: 2 },
      { sourceId: 's1', label: 'Alpha', count: 1 },
    ]);
  });

  it('disambiguates duplicate titles with kind and imported labels and ordinal suffix by source ID', () => {
    const options = buildSourceOptions([
      hit({ cardId: 'c1', sourceId: 'b', sourceKind: 'pdf' }),
      hit({ cardId: 'c2', sourceId: 'a', sourceKind: 'pdf' }),
      hit({ cardId: 'c3', sourceId: 'c', sourceKind: 'text' }),
      hit({ cardId: 'c4', sourceId: 'd', sourceTitle: 'Distinct title ' }),
    ], format);
    expect(options).toEqual([
      { sourceId: 'b', label: 'Notes / PDF / 2026-12-10 #2', count: 1 },
      { sourceId: 'a', label: 'Notes / PDF / 2026-12-10 #1', count: 1 },
      { sourceId: 'c', label: 'Notes / TEXT / 2026-12-10', count: 1 },
      { sourceId: 'd', label: 'Distinct title ', count: 1 },
    ]);
  });
});
