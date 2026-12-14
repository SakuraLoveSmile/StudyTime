import { t } from '@/copy/zh-CN';
import type { CardView, DeckSummary, FrameView, LessonOpen, LessonView, LibraryView, SourceSummary, TodayView } from '../types';
import raw from './manage.json';
import { now } from './data';

type LibraryItem = (typeof raw.library)[number]['items'][number];

function importedOn(label?: string): string {
  if (!label) return now.slice(0, 10);
  const match = /^(\d+) 月 (\d+) 日$/.exec(label);
  if (!match) throw new Error(`Unknown manage fixture date: ${label}`);
  return `${now.slice(0, 4)}-${match[1]!.padStart(2, '0')}-${match[2]!.padStart(2, '0')}`;
}

function sourceSummary(item: LibraryItem): SourceSummary {
  const extra = item as LibraryItem & { pending?: number; progress?: number; page?: number; pages?: number };
  return {
    id: item.title,
    title: item.title,
    kind: item.kind as SourceSummary['kind'],
    status: item.status as SourceSummary['status'],
    importedOn: importedOn(item.date),
    cards: item.cards ?? 0,
    ...('pending' in extra ? { pending: extra.pending } : {}),
    ...('progress' in extra ? { progress: extra.progress } : {}),
    ...('page' in extra ? { page: extra.page } : {}),
    ...('pages' in extra ? { pages: extra.pages } : {}),
  };
}

function deckSummary(name: string, cards?: number, mastery?: number): DeckSummary {
  const deck = raw.decks.find((entry) => entry.name === name);
  return { id: name, name, cards: cards ?? deck?.cards ?? 0, mastery: mastery ?? deck?.mastery ?? 0 };
}

export function manageLibraryView(): LibraryView {
  const groups = raw.library.map((group) => ({
    deck: deckSummary(group.deck),
    sources: group.items.map(sourceSummary),
  }));
  return {
    decks: raw.decks.map((deck) => deckSummary(deck.name)),
    groups,
    sourceCount: groups.reduce((sum, group) => sum + group.sources.length, 0),
  };
}

function card(id: keyof typeof raw.cards, paused = false): CardView {
  const value = raw.cards[id];
  const match = /^第 (\d+) 节「(.+)」$/.exec(value.src.where);
  if (!match) throw new Error(`Unknown manage fixture location: ${value.src.where}`);
  return {
    id,
    q: value.q,
    one: value.one,
    pts: [...value.pts],
    deep: value.deep,
    followups: [...value.fu],
    status: 'adopted',
    paused,
    difficulty: value.diff as CardView['difficulty'],
    level: value.mastery as CardView['level'],
    where: { kind: 'section', n: Number(match[1]), title: match[2] },
    quote: { before: value.src.before, text: value.src.quote, after: value.src.after, verified: true },
  };
}

export function manageLessonFixture(state: string): { lesson: LessonView; lessonOpen: LessonOpen; manage?: FrameView['manage'] } {
  const value = raw.lesson;
  const lesson: LessonView = {
    sourceId: value.title,
    deck: value.deck,
    title: value.title,
    origin: value.origin,
    kind: 'web',
    url: 'https://blog.example.dev/java-concurrency-60',
    material: value.materialType === t('material.qa') ? 'qa' : 'article',
    importedOn: importedOn(value.date),
    view: 'read',
    summary: [value.summary[0], value.summary[1], value.summary[2]],
    mastery: { ...value.mastery },
    sections: value.sections.map((section) => ({
      id: section.id,
      title: section.title,
      count: section.count,
      cards: [card(section.card as keyof typeof raw.cards, state === 'lesson-card-paused' && section.card === 'java-meta')],
    })),
  };
  const lessonOpen: LessonOpen = { cardId: 'java-meta', tab: 'one', source: false };
  if (state === 'lesson-card-menu') return { lesson, lessonOpen, manage: { kind: 'card-menu', cardId: 'java-meta' } };
  if (state === 'lesson-delete-card') return { lesson, lessonOpen, manage: { kind: 'card-delete', cardId: 'java-meta' } };
  return { lesson, lessonOpen };
}

export function manageTodayView(): TodayView {
  const value = raw.today;
  return {
    now,
    hasSources: true,
    due: value.due,
    reviewDue: value.reviewCount,
    newToday: value.newCount,
    dueTomorrow: Number(value.forecast[1]?.[1] ?? 0),
    streak: value.streak,
    heat: Array.from(value.heat, (digit) => Number(digit) as 0 | 1 | 2 | 3),
    forecast: value.forecast.map(([, count]) => Number(count)),
    decks: raw.decks.map((deck) => deck.name === 'React'
      ? deckSummary(deck.name, 0, 0)
      : deckSummary(deck.name)),
    recent: value.recent.map((item) => sourceSummary(item as LibraryItem)),
  };
}

export function manageFixture(state: string): Omit<FrameView, 'shell'> {
  if (state.startsWith('lesson-')) return manageLessonFixture(state);
  if (state.startsWith('library-')) {
    const library = manageLibraryView();
    if (state === 'library-source-menu') {
      return { library, manage: { kind: 'source-menu', sourceId: 'Redis 高频面试题 30 问' } };
    }
    if (state === 'library-move-source') {
      return { library, manage: { kind: 'move-source', sourceId: raw.move.source } };
    }
    if (state === 'library-rename-deck') {
      return { library, manage: { kind: 'rename-deck', deckId: 'React', name: 'Redis' } };
    }
    return { library, manage: { kind: 'delete-source', sourceId: raw.move.source } };
  }
  return { today: manageTodayView() };
}