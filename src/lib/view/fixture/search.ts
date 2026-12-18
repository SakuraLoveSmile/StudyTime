import { literalTokens, segmentsContainAllTokens } from '@/lib/search/match';
import type { SearchHit, SearchSourceKind } from '@/lib/search/types';
import type {
  CardView,
  DeckSummary,
  LessonOpen,
  LessonSearchLocationView,
  LessonView,
  LibraryView,
  SearchFrameView,
  SourceSummary,
} from '../types';

interface FixtureCard {
  id: string;
  title: string;
  answer: string;
  source: string;
  sourceKind: SearchSourceKind;
  sourceImportedAt: string;
}

const FIXED_BASE = Date.UTC(2026, 11, 3, 9, 0, 0);

const SOURCES: { title: string; kind: SearchSourceKind; importedAt: string; cards: number; date: string }[] = [
  { title: 'Redis 高频面试题 30 问', kind: 'web', importedAt: '2026-12-14T09:00:00.000Z', cards: 18, date: '2026-12-14' },
  { title: 'HTTP 缓存机制详解', kind: 'web', importedAt: '2026-12-11T09:00:00.000Z', cards: 8, date: '2026-12-11' },
  { title: 'React 状态管理清单', kind: 'web', importedAt: '2026-12-08T09:00:00.000Z', cards: 16, date: '2026-12-08' },
  { title: 'TCP 连接管理图解', kind: 'web', importedAt: '2026-12-13T09:00:00.000Z', cards: 8, date: '2026-12-13' },
  { title: '深入理解 JVM 第 3 章.pdf', kind: 'pdf', importedAt: '2026-12-12T09:00:00.000Z', cards: 11, date: '2026-12-12' },
  { title: 'Java 并发 AQS 源码笔记', kind: 'text', importedAt: '2026-12-07T09:00:00.000Z', cards: 11, date: '2026-12-07' },
  { title: '计算机网络速记', kind: 'text', importedAt: '2026-12-09T09:00:00.000Z', cards: 8, date: '2026-12-09' },
  { title: '数据库笔记：在非常长的主题和来源名称下，如何验证联合索引有没有命中', kind: 'web', importedAt: '2026-12-10T09:00:00.000Z', cards: 1, date: '2026-12-10' },
];

const SOURCE_BY_TITLE = new Map(SOURCES.map((source) => [source.title, source]));

const CARD_DATA: { id: string; title: string; answer: string; source: string }[] = [
  { id: 'cache-pattern', title: '怎么区分缓存穿透、击穿和雪崩？', answer: '缓存穿透查的是不存在的数据；击穿是热点键过期；雪崩是大量键同时过期。', source: 'Redis 高频面试题 30 问' },
  { id: 'cache-expire', title: '浏览器怎样判断缓存是否过期？', answer: '先看 Cache-Control 的 max-age；没有明确指令时，再参考 Expires。', source: 'HTTP 缓存机制详解' },
  { id: 'http-validator', title: 'ETag 和 Last-Modified 有什么区别？', answer: '两者都用于协商缓存。ETag 比对内容标识，Last-Modified 比对修改时间。', source: 'HTTP 缓存机制详解' },
  { id: 'react-memo', title: 'useMemo 和 useCallback 有什么区别？', answer: 'useMemo 缓存计算结果，useCallback 保留函数引用。两者都依赖传入的依赖项。', source: 'React 状态管理清单' },
  { id: 'redis-expiry', title: 'Redis 怎样处理过期键？', answer: '访问时惰性删除，并定期抽样清理过期的缓存键。', source: 'Redis 高频面试题 30 问' },
  { id: 'http-304', title: '收到 HTTP 304 后，浏览器会做什么？', answer: '复用已保存的响应体，并根据响应头更新有效期。', source: 'HTTP 缓存机制详解' },
  { id: 'db-index', title: '当联合索引同时包含状态、主题、创建时间和长标题时，为什么不能只看查询里有没有这些字段？', answer: '能否用上联合索引，取决于条件是否从索引的最左列连续匹配；只匹配后面的创建时间或长标题，并不意味着可以直接跳到想找的区间。', source: '数据库笔记：在非常长的主题和来源名称下，如何验证联合索引有没有命中' },
  { id: 'react-state', title: 'React 组件共享状态时，应该把状态放在哪里？', answer: '放到需要这份数据的组件之间最近的公共父组件，再通过 props 下发。', source: 'React 状态管理清单' },
  { id: 'tcp', title: 'TCP 连接建立为什么需要三次握手？', answer: '两端都要确认自己的发送和接收能正常工作，并交换初始序列号。', source: 'TCP 连接管理图解' },
  { id: 'java', title: 'AQS 用什么表示同步状态？', answer: '用一个整数 state 表示状态，结合等待队列管理竞争线程。', source: 'Java 并发 AQS 源码笔记' },
  { id: 'jvm', title: '哪些对象可以作为 GC Roots？', answer: '例如栈帧中局部变量引用的对象、类静态属性引用的对象。', source: '深入理解 JVM 第 3 章.pdf' },
  { id: 'net', title: 'HTTP/2 为什么能复用连接？', answer: '一条连接里可以容纳多个独立的流，帧用流编号区分。', source: '计算机网络速记' },
];

const FIXTURE_CARDS: FixtureCard[] = CARD_DATA.map((card) => {
  const source = SOURCE_BY_TITLE.get(card.source)!;
  return {
    ...card,
    sourceKind: source.kind,
    sourceImportedAt: source.importedAt,
  };
});

function createdAtFor(index: number): string {
  return new Date(FIXED_BASE - index * 60_000).toISOString();
}

function searchHit(card: FixtureCard, index: number): SearchHit & { createdAt: string } {
  return {
    cardId: card.id,
    sourceId: card.source,
    sourceTitle: card.source,
    sourceKind: card.sourceKind,
    sourceImportedAt: card.sourceImportedAt,
    title: card.title,
    excerpt: card.answer,
    answerTab: 'one',
    createdAt: createdAtFor(index),
  };
}

export function searchFixtureResults(query: string): SearchHit[] {
  const tokens = literalTokens(query);
  if (tokens.length === 0) return [];
  return FIXTURE_CARDS
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => segmentsContainAllTokens([card.title, card.answer, card.source], tokens))
    .map(({ card, index }) => searchHit(card, index))
    .sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
      return a.cardId < b.cardId ? -1 : a.cardId > b.cardId ? 1 : 0;
    })
    .map((item) => ({
      cardId: item.cardId,
      sourceId: item.sourceId,
      sourceTitle: item.sourceTitle,
      sourceKind: item.sourceKind,
      sourceImportedAt: item.sourceImportedAt,
      title: item.title,
      excerpt: item.excerpt,
      answerTab: item.answerTab,
    }));
}

const DECKS: DeckSummary[] = [
  { id: 'Redis', name: 'Redis', cards: 18, mastery: 67 },
  { id: '计算机网络', name: '计算机网络', cards: 24, mastery: 83 },
  { id: 'Java 并发', name: 'Java 并发', cards: 22, mastery: 37 },
  { id: 'React', name: 'React', cards: 16, mastery: 55 },
];

const GROUPS: { deck: string; titles: string[] }[] = [
  { deck: 'Redis', titles: ['Redis 高频面试题 30 问'] },
  { deck: '计算机网络', titles: ['TCP 连接管理图解', 'HTTP 缓存机制详解', '计算机网络速记'] },
  { deck: 'Java 并发', titles: ['深入理解 JVM 第 3 章.pdf', 'Java 并发 AQS 源码笔记'] },
  { deck: 'React', titles: ['React 状态管理清单'] },
];

function sourceSummary(title: string): SourceSummary {
  const source = SOURCE_BY_TITLE.get(title)!;
  return {
    id: source.title,
    title: source.title,
    kind: source.kind,
    status: 'ready',
    importedOn: source.date,
    cards: source.cards,
  };
}

export function searchLibraryView(): LibraryView {
  const decks = DECKS.map((deck) => ({ ...deck }));
  const groups = GROUPS.map((group) => ({
    deck: { ...decks.find((deck) => deck.name === group.deck)! },
    sources: group.titles.map(sourceSummary),
  }));
  return {
    decks,
    groups,
    sourceCount: groups.reduce((sum, group) => sum + group.sources.length, 0),
  };
}

export const SEARCH_FRAME_STATES = ['entry', 'results', 'empty', 'loading', 'error', 'edge', 'lesson'] as const;
export type SearchFrameState = typeof SEARCH_FRAME_STATES[number];

export function isSearchFrameState(state: string): state is SearchFrameState {
  return (SEARCH_FRAME_STATES as readonly string[]).includes(state);
}

function resultFrame(state: Exclude<SearchFrameState, 'entry' | 'empty' | 'error' | 'lesson'>, source?: string): SearchFrameView {
  const query = state === 'edge' ? '索引' : '缓存';
  const hits = searchFixtureResults(query);
  const filterSourceId = source && hits.some((hit) => hit.sourceId === source) ? source : null;
  return {
    draft: query,
    query,
    hits,
    resultState: 'results',
    filterSourceId,
    pending: state === 'loading',
  };
}

export function searchFrameFixture(state: Exclude<SearchFrameState, 'lesson'>, options: { source?: string } = {}): SearchFrameView {
  if (state === 'entry') {
    return { draft: '', query: null, hits: [], resultState: 'results', filterSourceId: null, pending: false };
  }
  if (state === 'empty') {
    return { draft: '量子纠错', query: '量子纠错', hits: [], resultState: 'empty', filterSourceId: null, pending: false };
  }
  if (state === 'error') {
    return { draft: '缓存', query: '缓存', hits: [], resultState: 'error', filterSourceId: null, pending: false };
  }
  return resultFrame(state, options.source);
}

function cardView(card: FixtureCard): CardView {
  return {
    id: card.id,
    q: card.title,
    one: card.answer,
    pts: [card.answer],
    deep: card.answer,
    followups: [],
    status: 'adopted',
    paused: false,
    difficulty: 2,
    level: 0,
    where: { kind: 'section', n: 1, title: '问答卡片' },
    quote: { before: '', text: card.answer, after: '', verified: true },
  };
}

export function searchLessonFixture(): { lesson: LessonView; lessonOpen: LessonOpen; searchLocation: LessonSearchLocationView } {
  const source = SOURCE_BY_TITLE.get('Redis 高频面试题 30 问')!;
  const cards = FIXTURE_CARDS.filter((card) => card.source === source.title).map(cardView);
  const lesson: LessonView = {
    sourceId: source.title,
    deck: 'Redis',
    title: source.title,
    origin: 'blog.example.dev/redis-interview-30',
    kind: 'web',
    url: 'https://blog.example.dev/redis-interview-30',
    material: 'qa',
    importedOn: source.date,
    view: 'read',
    summary: [
      '缓存穿透查不存在的数据，击穿是热点键过期，雪崩是大量键同时过期。',
      '过期键采用惰性删除与定期抽样清理。',
      '合理设置过期策略可以降低数据库压力。',
    ],
    mastery: { mastered: 0, learning: 0, new: cards.length, total: cards.length },
    sections: [{
      id: 's1',
      title: '问答卡片',
      count: cards.length,
      cards,
    }],
  };
  const lessonOpen: LessonOpen = { cardId: 'cache-pattern', tab: 'one', source: false };
  const searchLocation: LessonSearchLocationView = {
    cardId: 'cache-pattern',
    token: ['frame', 'search', 'location', 'token'].join('-'),
    query: '缓存',
    answerTab: 'one',
  };
  return { lesson, lessonOpen, searchLocation };
}
