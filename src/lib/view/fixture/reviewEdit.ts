import type {
  CardView,
  DeckSummary,
  DraftEditValues,
  FrameView,
  LessonView,
  MarkedSaid,
  ReviewCard,
  ReviewStepView,
  ReviewView,
  SourceSummary,
  SourceKind,
  SourceStatus,
  TodayView,
  Where,
} from '../types';
import re from './review-edit.json';

export const REVIEW_EDIT_STATES = [
  'review-question', 'review-answer', 'review-rated', 'review-undone', 'review-marked',
  'review-refused', 'review-undo-failed', 'review-mark-failed', 'review-own',
  'done-marked', 'done-cleared', 'done-plain', 'done-more', 'done-more-failed',
  'done-empty', 'done-all-marked', 'done-next',
  'fix-list', 'fix-said', 'fix-delete', 'fix-edge', 'fix-cleared', 'fix-empty',
  'today-marked', 'today-clear',
  'lesson-menu', 'lesson-marked', 'lesson-own',
  'edit-card', 'edit-missing', 'write-card', 'write-failed', 'write-gone',
  'source-delete',
] as const;

const BASE_REVIEW = new Set(['review-question', 'review-answer']);
const NOW = '2026-12-24T09:00:00';

type RawCard = {
  own?: boolean; deck: string; sec: string; src: string; where: string;
  q: string; one: string; pts: string[]; deep: string; fu: string[];
  quote: string; intervals: string[];
};
type RawState = {
  due?: number; card?: string; index?: number; total?: number; shown?: boolean;
  step?: { state: string; rating?: string; last?: { state: string; rating?: string } };
  done?: [number, number, number]; nextDue?: number; marked?: string[];
  handled?: boolean; said?: { how: string; before: string | null };
  failed?: { id: string; action: string }; dialog?: string; target?: string;
  edited?: boolean; missing?: boolean; openFailed?: boolean;
  waiting?: number; open?: string; menu?: string; markedCard?: string; own?: string;
  section?: string; filled?: boolean; gone?: boolean;
  retitled?: Record<string, string>;
};
type RawLessonCard = { id: string; q: string; diff: number; mastery: number };
type RawLessonSection = { id: string; title: string; cards: RawLessonCard[] };

const reTyped = re as unknown as {
  now: { date: string };
  decks: { name: string; cards: number; mastery: number }[];
  today: {
    due: number; reviewCount: number; newCount: number; streak: number; heat: string;
    forecast: [string, number][]; recent: { title: string; kind: string; cards: number; status: string; label?: string }[];
  };
  todayClear: {
    due: number; tomorrow: number; streak: number; heat: string;
    forecast: [string, number][]; recent: { title: string; kind: string; cards: number; status: string; label?: string }[];
  };
  library: { deck: string; cards: number; mastery: number; items: {
    title: string; kind: string; cards: number; date: string; status: string; label?: string; own?: number;
  }[] }[];
  lesson: { deck: string; title: string; src: string; summary: [string, string, string]; mastery: [number, number, number]; sections: RawLessonSection[] };
  cards: Record<string, RawCard>;
  states: Record<string, RawState>;
  edited: { q: string; one: string; pts: string[]; deep: string; quote: string; badQuote: string };
};

const RATINGS: Record<string, 1 | 2 | 3 | 4> = { 忘了: 1, 模糊: 2, 记得: 3, 秒答: 4 };
const KINDS: Record<string, SourceKind> = { 网页: 'web', PDF: 'pdf', 文本: 'text' };

function rawState(state: string): { raw: string; value: RawState } {
  const raw = state.startsWith('fx-') ? state.slice(3) : state;
  return { raw, value: reTyped.states[raw] ?? {} };
}

export function isReviewEditState(state: string): boolean {
  const raw = state.startsWith('fx-') ? state.slice(3) : state;
  if (!(REVIEW_EDIT_STATES as readonly string[]).includes(raw)) return false;
  if (BASE_REVIEW.has(raw)) return state.startsWith('fx-');
  return true;
}

const SCREENS: Record<string, FrameView['shell']['screen']> = {};
for (const state of REVIEW_EDIT_STATES) {
  if (state.startsWith('review-') || state.startsWith('done-') || state.startsWith('fix-')) SCREENS[state] = 'review';
  else if (state.startsWith('today-')) SCREENS[state] = 'today';
  else if (state.startsWith('lesson-')) SCREENS[state] = 'lesson';
  else if (state.startsWith('write-')) SCREENS[state] = 'lesson';
  else if (state === 'source-delete') SCREENS[state] = 'library';
  else SCREENS[state] = 'review';
}

export function reviewEditShell(state: string) {
  const { raw, value } = rawState(state);
  return { screen: SCREENS[raw] ?? 'review', due: value.due ?? 0 };
}

function parseWhere(where: string): Where {
  const section = /^第 (\d+) 节「(.+)」$/u.exec(where);
  if (section) return { kind: 'section', n: Number(section[1]), title: section[2]! };
  const page = /^第 (\d+) 页$/u.exec(where);
  if (page) return { kind: 'page', page: Number(page[1]) };
  throw new Error(`Unknown review-edit location: ${where}`);
}

function intervalMs(label: string): number {
  const match = /^(\d+) (分钟|小时|天|个月|年)$/.exec(label);
  if (!match) throw new Error(`Unknown interval: ${label}`);
  const n = Number(match[1]);
  if (match[2] === '分钟') return n * 60_000;
  if (match[2] === '小时') return n * 3_600_000;
  if (match[2] === '天') return n * 86_400_000;
  if (match[2] === '个月') return n * 30 * 86_400_000;
  return n * 365 * 86_400_000;
}

function cardFrom(id: string, options: { own?: boolean; marked?: boolean; level?: number; difficulty?: number; sectionTitle?: string } = {}): ReviewCard {
  const raw = reTyped.cards[id];
  if (!raw) throw new Error(`Unknown fixture card: ${id}`);
  const own = options.own ?? raw.own === true;
  const where: Where = own
    ? { kind: 'section', n: 2, title: options.sectionTitle ?? raw.sec }
    : parseWhere(raw.where);
  return {
    id,
    q: raw.q,
    one: raw.one,
    pts: [...raw.pts],
    deep: raw.deep,
    followups: [...raw.fu],
    status: 'adopted',
    paused: false,
    ...(own ? { own: true as const } : {}),
    ...(options.marked ? { marked: true as const } : {}),
    difficulty: (options.difficulty ?? 1) as 1 | 2 | 3,
    level: (options.level ?? 1) as 0 | 1 | 2,
    where,
    quote: own
      ? { before: '', text: '', after: '', verified: false }
      : { before: '', text: raw.quote, after: '', verified: true },
    sourceId: raw.src,
    deck: raw.deck,
    section: raw.sec,
    sourceTitle: raw.src,
  };
}

function stepView(step: RawState['step']): ReviewStepView | undefined {
  if (!step) return undefined;
  if (step.state === 'rated') return { state: 'rated', rating: RATINGS[step.rating ?? ''] ?? 1 };
  if (step.state === 'marked' || step.state === 'marked-last') return { state: 'marked' };
  if (step.state === 'undone') return { state: 'undone', rating: RATINGS[step.rating ?? ''] ?? 1 };
  if (step.state === 'refused') return { state: 'refused' };
  if (step.state === 'undo-failed') return { state: 'undo-failed' };
  if (step.state === 'mark-failed') {
    return {
      state: 'mark-failed',
      last: step.last
        ? { state: 'rated', rating: RATINGS[step.last.rating ?? ''] ?? 1 }
        : undefined,
    };
  }
  return undefined;
}

function reviewFixture(raw: string, value: RawState): { review?: ReviewView; waiting?: FrameView['waiting'] } {
  if (raw.startsWith('fix-') || raw === 'edit-card' || raw === 'edit-missing') {
    const cards = (value.marked ?? []).map((id) => cardFrom(id));
    const initial: NonNullable<FrameView['waiting']>['initial'] = {};
    if (value.said) {
      initial.said = { state: value.said.how as MarkedSaid, before: value.said.before };
    }
    if (value.failed) {
      initial.failed = {
        cardId: value.failed.id,
        how: value.failed.action === 'back' ? 'back' : 'paused',
      };
    }
    if (value.dialog === 'delete') {
      initial.dialog = { cardId: value.target ?? cards[0]?.id ?? '', kind: 'delete' };
    }
    if (value.dialog === 'edit') {
      const edited = reTyped.edited;
      const values: DraftEditValues = {
        q: edited.q,
        one: edited.one,
        ptsText: edited.pts.join('\n'),
        deep: edited.deep,
        quote: value.missing ? edited.badQuote : edited.quote,
      };
      initial.dialog = {
        cardId: value.target ?? '',
        kind: 'edit',
        values,
        quoteState: value.missing ? 'missing' : 'ok',
      };
    }
    if (raw === 'fix-cleared') initial.left = value.due ?? 0;
    return {
      waiting: {
        cards,
        ...(Object.keys(initial).length > 0 ? { initial } : {}),
      },
    };
  }
  const cardId = value.card ?? 'java-size';
  const card = cardFrom(cardId);
  const step = stepView(value.step);
  if (raw.startsWith('done-')) {
    const base = {
      step,
      left: value.due ?? 0,
      ...(value.openFailed ? { moreFailed: true as const } : {}),
      marked: (value.marked ?? []).map((id) => cardFrom(id)),
    };
    if (value.done) {
      return {
        review: {
          phase: 'done',
          done: { count: value.done[0], good: value.done[1], tomorrow: value.done[2] },
          ...base,
          ...(raw === 'done-cleared' ? { marked: [], markedInitial: { left: value.due ?? 0 } } : {}),
        },
      };
    }
    return {
      review: {
        phase: 'empty',
        nextDue: value.nextDue ?? 0,
        ...base,
      },
    };
  }
  const intervals = value.shown
    ? (reTyped.cards[cardId]!.intervals.map(intervalMs) as [number, number, number, number])
    : undefined;
  return {
    review: {
      phase: value.shown ? 'answer' : 'question',
      card,
      index: value.index,
      total: value.total,
      intervals,
      step,
      left: value.due ?? 0,
    },
  };
}

function todayFixture(raw: string, value: RawState): TodayView {
  const source = raw === 'today-clear' ? reTyped.todayClear : reTyped.today;
  const recent: SourceSummary[] = source.recent.map((item) => {
    const match = /待审 (\d+)/.exec(item.label ?? '');
    const status = item.status as SourceStatus;
    return {
      id: item.title,
      title: item.title,
      kind: KINDS[item.kind] ?? 'web',
      status,
      importedOn: '2026-12-24',
      cards: item.cards,
      ...(match ? { pending: Number(match[1]) } : {}),
    };
  });
  const decks: DeckSummary[] = reTyped.decks.map((deck) => ({
    id: deck.name, name: deck.name, cards: deck.cards, mastery: deck.mastery,
  }));
  return {
    now: NOW,
    hasSources: true,
    due: source.due,
    reviewDue: raw === 'today-clear' ? 0 : reTyped.today.reviewCount,
    newToday: raw === 'today-clear' ? 0 : reTyped.today.newCount,
    dueTomorrow: source.forecast[1]?.[1] ?? 0,
    streak: source.streak,
    heat: Array.from(source.heat, (digit) => Number(digit) as 0 | 1 | 2 | 3),
    forecast: source.forecast.map(([, count]) => Number(count)),
    decks,
    recent,
    marked: value.waiting ?? 3,
  };
}

function lessonFixture(raw: string, value: RawState): { lesson: LessonView; lessonOpen?: FrameView['lessonOpen']; manage?: FrameView['manage']; lessonWrite?: FrameView['lessonWrite'] } {
  const retitled = value.retitled ?? {};
  const ownState = raw === 'lesson-own';
  const markedId = raw === 'lesson-marked' ? value.markedCard ?? 'java-size' : undefined;
  const sections = reTyped.lesson.sections.map((section, sectionIndex) => {
    const title = retitled[section.title] ?? section.title;
    const cards: CardView[] = section.cards.map((entry) => {
      const full = reTyped.cards[entry.id];
      if (full) {
        return cardFrom(entry.id, {
          marked: entry.id === markedId,
          level: entry.mastery,
          difficulty: entry.diff,
          sectionTitle: title,
        });
      }
      return {
        id: entry.id,
        q: entry.q,
        one: '',
        pts: [],
        deep: '',
        followups: [],
        status: 'adopted',
        paused: false,
        ...(entry.id === markedId ? { marked: true as const } : {}),
        difficulty: entry.diff as 1 | 2 | 3,
        level: entry.mastery as 0 | 1 | 2,
        where: { kind: 'section', n: sectionIndex + 1, title },
        quote: { before: '', text: '', after: '', verified: false },
      };
    });
    if (ownState && section.id === 's2') {
      const own = cardFrom('own-reject', { own: true, level: 0, sectionTitle: title });
      cards.push(own);
    }
    return { id: section.id, title, count: cards.length, cards };
  });
  const mastery = ownState
    ? { mastered: 0, learning: 11, new: 2, total: 13 }
    : { mastered: reTyped.lesson.mastery[0], learning: reTyped.lesson.mastery[1], new: reTyped.lesson.mastery[2], total: 12 };
  const lesson: LessonView = {
    sourceId: reTyped.lesson.title,
    deck: reTyped.lesson.deck,
    title: reTyped.lesson.title,
    origin: '',
    kind: 'text',
    material: 'article',
    importedOn: '2026-12-16',
    view: 'read',
    summary: [...reTyped.lesson.summary],
    mastery,
    sections,
  };
  const openCard = value.open ?? 'java-size';
  const lessonOpen = raw.startsWith('write-') ? undefined : { cardId: openCard, tab: 'one' as const, source: false };
  const manage: FrameView['manage'] = value.menu ? { kind: 'card-menu', cardId: value.menu } : undefined;
  let lessonWrite: FrameView['lessonWrite'];
  if (raw.startsWith('write-')) {
    const section = sections.find((item) => item.title === value.section) ?? sections[0]!;
    const filled = value.filled
      ? {
        q: '线程池拒绝策略有哪几种？什么时候会触发？',
        one: '队列满了、线程数也到了上限就触发。默认的 AbortPolicy 抛异常，另外三种是调用者自己执行、直接丢弃、丢弃队列里最旧的。',
        ptsText: '',
        deep: '',
        quote: '',
      }
      : undefined;
    lessonWrite = {
      section: { id: section.id, title: value.section ?? section.title },
      ...(filled ? { values: filled } : {}),
      ...(value.failed ? { failed: value.gone ? 'section' as const : 'request' as const } : {}),
    };
  }
  return { lesson, lessonOpen, manage, lessonWrite };
}

function libraryFixture(value: RawState): Omit<FrameView, 'shell'> {
  const decks = reTyped.decks.map((deck) => ({ id: deck.name, name: deck.name, cards: deck.cards, mastery: deck.mastery }));
  const groups = reTyped.library.map((group) => {
    const deck = { id: group.deck, name: group.deck, cards: group.cards, mastery: group.mastery };
    const dateMatch = (label: string) => {
      const match = /^(\d+) 月 (\d+) 日$/.exec(label);
      return match ? `2026-${match[1]!.padStart(2, '0')}-${match[2]!.padStart(2, '0')}` : '2026-12-24';
    };
    return {
      deck,
      sources: group.items.map((item) => {
        const pendingMatch = /待审 (\d+)/.exec(item.label ?? '');
        return {
          id: item.title,
          title: item.title,
          kind: KINDS[item.kind] ?? 'web',
          status: item.status as SourceStatus,
          importedOn: dateMatch(item.date),
          cards: item.cards,
          ...(pendingMatch ? { pending: Number(pendingMatch[1]) } : {}),
          ...(item.own ? { own: item.own } : {}),
        };
      }),
    };
  });
  const sourceCount = groups.reduce((sum, group) => sum + group.sources.length, 0);
  return {
    library: { decks, groups, sourceCount },
    manage: value.dialog === 'source' ? { kind: 'delete-source', sourceId: 'Java 并发 AQS 源码笔记' } : undefined,
  };
}

export function reviewEditFixture(state: string): Omit<FrameView, 'shell'> {
  const { raw, value } = rawState(state);
  if (raw.startsWith('today-')) return { today: todayFixture(raw, value) };
  if (raw.startsWith('lesson-') || raw.startsWith('write-')) return lessonFixture(raw, value);
  if (raw === 'source-delete') return libraryFixture(value);
  return reviewFixture(raw, value);
}
