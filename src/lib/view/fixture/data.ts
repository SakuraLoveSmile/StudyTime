import data from '../../../../docs/design/mvp/2026-12-03/fixtures/canvas-data.json';
import { t } from '@/copy/zh-CN';
import type { DeckSummary, SourceSummary } from '../types';

export { data };
export const now = '2026-12-03T09:00:00';
const libraryItems = data.library.flatMap<Pick<FixtureSource, 'title' | 'date'>>(group => group.items);

export function dateFromLabel(value: string): string {
  const match = /^(\d+) 月 (\d+) 日$/.exec(value);
  if (!match) throw new Error(`Unknown fixture date: ${value}`);
  return `${now.slice(0, 4)}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`;
}

export function deckSummary(deck: typeof data.decks[number]): DeckSummary {
  return { ...deck, id: deck.name };
}

type FixtureSource = { title: string; kind: string; status: string; cards?: number; reason?: string;
  date?: string; progress?: number; pending?: number; page?: number; pages?: number };

export function sourceSummary(item: FixtureSource): SourceSummary {
  const { title, kind, status, reason, date, ...counts } = item;
  if (kind !== 'web' && kind !== 'pdf' && kind !== 'text') throw new Error(`Unknown fixture kind: ${kind}`);
  if (status !== 'ready' && status !== 'running' && status !== 'review' && status !== 'failed') {
    throw new Error(`Unknown fixture status: ${status}`);
  }
  if (reason && reason !== t('source.reason.login')) throw new Error(`Unknown fixture reason: ${reason}`);
  const dateLabel = date ?? libraryItems.find(source => source.title === title)?.date;
  return {
    id: title, title, kind, status, ...counts,
    importedOn: dateLabel ? dateFromLabel(dateLabel) : now.slice(0, 10),
    ...(reason ? { reason: 'login' } : {}),
  };
}
