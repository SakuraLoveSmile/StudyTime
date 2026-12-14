import { t } from '@/copy/zh-CN';
import type { FollowupChipView } from '@/lib/followup/types';
import type {
  CardView,
  DeckSummary,
  ImportView,
  LessonOpen,
  LessonView,
  LibraryView,
  LogLine,
  ReviewView,
  SourceSummary,
} from '../types';
import raw from './followup.json';
import { dateFromLabel } from './data';

const SOURCE_ID = raw.lesson.title;
const DATE = dateFromLabel(raw.lesson.date);
type CardId = keyof typeof raw.cards;

function interval(label: string): number {
  const match = /^(\d+) (分钟|天)$/.exec(label);
  if (!match) throw new Error(`Unknown follow-up fixture interval: ${label}`);
  return Number(match[1]) * (match[2] === '天' ? 86_400_000 : 60_000);
}

function cardView(id: CardId, sectionIdx: number, states?: FollowupChipView[]): CardView {
  const card = raw.cards[id];
  if (!card) throw new Error(`Unknown follow-up fixture card: ${id}`);
  return {
    id,
    q: card.q,
    one: card.one,
    pts: [...card.pts],
    deep: card.deep,
    followups: [...card.fu],
    ...(states ? { followupStates: states } : {}),
    status: 'adopted',
    paused: false,
    difficulty: card.diff as CardView['difficulty'],
    level: card.mastery as CardView['level'],
    where: { kind: 'section', n: sectionIdx, title: card.sec },
    quote: {
      before: card.src.before,
      text: card.src.quote,
      after: card.src.after,
      verified: true,
    },
  };
}

function lessonView(): LessonView {
  return {
    sourceId: SOURCE_ID,
    deck: raw.lesson.deck,
    title: raw.lesson.title,
    origin: raw.lesson.origin,
    kind: 'web',
    url: raw.import.url,
    material: raw.lesson.materialType === t('material.qa') ? 'qa' : 'article',
    importedOn: DATE,
    view: 'read',
    summary: [raw.lesson.summary[0], raw.lesson.summary[1], raw.lesson.summary[2]],
    mastery: { ...raw.lesson.mastery },
    sections: raw.lesson.sections.map((section, index) => ({
      id: section.id,
      title: section.title,
      count: section.count,
      cards: [cardView(section.card as CardId, index + 1)],
    })),
  };
}

function lessonStates(state: string): FollowupChipView[] {
  if (state === 'lesson-fu-generating') return [{ state: 'generating' }, { state: 'idle' }];
  if (state === 'lesson-fu-added') return [{ state: 'added' }, { state: 'idle' }];
  if (state === 'lesson-fu-failed') return [{ state: 'failed', reason: 'api' }, { state: 'idle' }];
  return [{ state: 'idle' }, { state: 'idle' }];
}

export function followupLessonFixture(state: string): { lesson: LessonView; lessonOpen: LessonOpen } {
  const lesson = lessonView();
  const target = lesson.sections.find((section) => section.id === 's3');
  if (!target) throw new Error('follow-up fixture is missing the persistence section');
  target.cards = target.cards.map((card) => card.id === 'rdb-aof'
    ? { ...card, followupStates: lessonStates(state) }
    : card);
  return { lesson, lessonOpen: { cardId: 'rdb-aof', tab: 'one', source: false } };
}

export function followupReviewFixture(): ReviewView {
  const rawCard = raw.cards['rdb-aof'];
  const [again, hard, good, easy] = raw.review.intervals.map(interval);
  return {
    phase: 'answer',
    index: raw.review.index,
    total: raw.review.total,
    typed: raw.review.mine,
    intervals: [again, hard, good, easy],
    card: {
      ...cardView('rdb-aof', 3, [{ state: 'generating' }, { state: 'idle' }]),
      sourceId: SOURCE_ID,
      deck: rawCard.deck,
      section: rawCard.sec,
      sourceTitle: raw.lesson.title,
    },
  };
}

function logLine(entry: { s: string; d: string; t: string }, step: 'followup' | 'verify'): LogLine {
  return {
    step,
    status: entry.s as LogLine['status'],
    detail: entry.d,
    seconds: Number(entry.t.slice(0, -1)),
  };
}

export function followupImportFixture(): ImportView {
  const [followup, verify] = raw.import.log;
  if (!followup || !verify) throw new Error('follow-up import fixture needs two log lines');
  const draft = raw.import.drafts[0];
  if (!draft) throw new Error('follow-up import fixture needs one draft');
  return {
    mode: 'link',
    input: { url: raw.import.url, text: '' },
    options: {
      decks: raw.decks.map(({ name }) => ({ id: name, name })),
      deck: raw.import.deck,
      kind: 'auto',
      size: 'standard',
    },
    phase: 'review',
    sourceId: SOURCE_ID,
    log: [logLine(followup, 'followup'), logLine(verify, 'verify')],
    summary: { kind: 'done', seconds: Number(raw.import.summary.seconds), cost: Number(raw.import.summary.cost) },
    drafts: {
      total: raw.import.draftTotal,
      rows: [{
        id: draft.id,
        q: draft.q,
        a: draft.a,
        one: draft.a,
        quote: draft.quote,
        verified: draft.verified,
        followup: true,
      }],
    },
  };
}

function deckSummary(name: string): DeckSummary {
  const deck = raw.decks.find((entry) => entry.name === name);
  if (!deck) throw new Error(`Unknown follow-up fixture deck: ${name}`);
  return { id: deck.name, ...deck };
}

export function followupLibraryFixture(): LibraryView {
  const groups = raw.library.map((group) => ({
    deck: deckSummary(group.deck),
    sources: group.items.map((item): SourceSummary => ({
      id: item.title,
      title: item.title,
      kind: item.kind as SourceSummary['kind'],
      status: item.status as SourceSummary['status'],
      importedOn: dateFromLabel(item.date),
      cards: 'cards' in item ? item.cards : undefined,
      pending: 'pending' in item ? item.pending : undefined,
      progress: 'progress' in item ? item.progress : undefined,
    })),
  }));
  return { decks: raw.decks.map((deck) => deckSummary(deck.name)), groups, sourceCount: groups.reduce((sum, group) => sum + group.sources.length, 0) };
}
