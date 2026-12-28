import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import { getDb, type Db } from '@/lib/db/client';
import { getLesson, getSettings, getSource, listDecks, listSources, markInterruptedRuns } from '@/lib/db/repo';
import { cards, decks, lessonSections, reviews } from '@/lib/db/schema';
import { t } from '@/copy/zh-CN';
import { followupKey } from '@/lib/followup/key';
import { resolveModelId } from '@/lib/distill/model';
import { repairOrphanedLessonSections } from '@/lib/distill/lesson-links';
import { MODEL_PRESETS } from '@/lib/settings/schema';
import type { FollowupChipView } from '@/lib/followup/types';
import type { Card } from '@/lib/db/schema';
import type {
  CardView,
  DeckSummary,
  LessonView,
  LibraryView,
  PdfPageLocation,
  ReviewCard,
  Screen,
  SettingsView,
  ShellView,
  SourceSummary,
  TodayView,
  Where,
} from '@/lib/view/types';
import { buildReviewQueue } from '@/lib/srs/queue';
import { inSchedule } from '@/lib/srs/rating';
import {
  dueCounts,
  forecastCounts,
  levelCounts,
  localDayKey,
  masteryLevel,
  masteryPercent,
  newCardsFirstRatedToday,
  streakAndHeat,
} from '@/lib/srs/stats';

let started = false;

export function ensureStartup(db: Db = getDb()): void {
  if (started) return;
  markInterruptedRuns(db);
  repairOrphanedLessonSections(db);
  started = true;
}

function localDate(isoDateTime: string): string {
  return localDayKey(new Date(isoDateTime));
}

function visibleCards(rows: Card[]): Card[] {
  return rows.filter((card) => card.deletedAt === null);
}

/** Paused and waiting cards still count as content; they only leave scheduling queries. */
function queuedCards(rows: Card[]): Card[] {
  return visibleCards(rows).filter((card) => inSchedule(card));
}

function activeCards(rows: Card[]): Card[] {
  return rows.filter((card) => card.deletedAt === null && card.pausedAt === null && (card.status === 'adopted' || card.status === 'pending'));
}

function visibleReviews(rows: { cardId: string; reviewedAt: string }[], cardRows: Card[]) {
  const visible = new Set(visibleCards(cardRows).map((card) => card.id));
  return rows.filter((review) => visible.has(review.cardId));
}

function statsCards(rows: Card[]) {
  return rows.map((card) => ({
    id: card.id,
    status: card.status,
    state: card.state,
    stability: card.stability,
    due: card.due,
    reps: card.reps,
  }));
}

function sourceSummary(row: ReturnType<typeof listSources>[number], own = 0): SourceSummary {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    status: row.status,
    importedOn: localDate(row.createdAt),
    cards: row.cards,
    pending: row.pending,
    progress: row.progress,
    page: row.page ?? undefined,
    pages: row.pages ?? undefined,
    reason: row.failReason ?? undefined,
    ...(own > 0 ? { own } : {}),
  };
}

function activeFollowupStates(rows: Card[]): Map<string, Card['status']> {
  const active = new Map<string, Card['status']>();
  for (const row of rows) {
    if (row.deletedAt === null && row.followupKey && (row.status === 'pending' || row.status === 'adopted')) {
      active.set(`${row.sourceId}\u0000${row.followupKey}`, row.status);
    }
  }
  return active;
}

function followupStatesFor(row: Card, active: Map<string, Card['status']>): FollowupChipView[] | undefined {
  if (row.followups.length === 0) return undefined;
  return row.followups.map((question) => {
    const status = active.get(`${row.sourceId}\u0000${followupKey(row.id, question)}`);
    return { state: status === 'pending' ? 'added' : status === 'adopted' ? 'generated' : 'idle' };
  });
}

/** Raw PDF page provenance before the legacy where fallback (SPEC §5.1, ARCHITECTURE §4). */
export function pdfPageLocationOf(row: Pick<Card, 'whereKind' | 'wherePage'>): PdfPageLocation {
  if (row.whereKind !== 'page') return { kind: 'unknown' };
  const raw: unknown = row.wherePage;
  if (raw === null || raw === undefined) return { kind: 'unknown' };
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0) return { kind: 'known', page: raw };
  return { kind: 'invalid' };
}

function cardView(row: Card, level = masteryLevel(row), followupStates?: FollowupChipView[]): CardView {
  const where: Where = row.whereKind === 'page'
    ? { kind: 'page', page: row.wherePage ?? 1 }
    : { kind: 'section', n: row.whereN ?? 1, title: row.whereTitle ?? '' };
  return {
    id: row.id,
    q: row.q,
    one: row.one,
    pts: row.pts,
    deep: row.deep,
    followups: row.followups,
    ...(followupStates ? { followupStates } : {}),
    status: row.status === 'pending' ? 'pending' : 'adopted',
    paused: row.pausedAt !== null,
    ...(row.markedAt !== null ? { marked: true as const } : {}),
    ...(row.kind === 'own' ? { own: true as const } : {}),
    difficulty: row.difficulty as CardView['difficulty'],
    level,
    where,
    pdfPageLocation: pdfPageLocationOf(row),
    quote: {
      before: row.quoteBefore,
      text: row.quote,
      after: row.quoteAfter,
      verified: row.quoteVerified,
    },
  };
}

function deckSummaries(db: Db, cardRows: Card[], sourceRows: ReturnType<typeof listSources>): DeckSummary[] {
  const byId = new Map(sourceRows.map((source) => [source.id, source]));
  return listDecks(db).map((deck) => {
    const own = cardRows.filter((card) =>
      card.deletedAt === null &&
      byId.get(card.sourceId)?.deckId === deck.id &&
      (card.status === 'adopted' || card.status === 'pending'));
    return { id: deck.id, name: deck.name, cards: own.length, mastery: masteryPercent(own) };
  });
}

export function getDue(now = new Date(), db: Db = getDb()): number {
  ensureStartup(db);
  const cardRows = db.select().from(cards).all();
  const reviewRows = visibleReviews(
    db.select({ cardId: reviews.cardId, reviewedAt: reviews.reviewedAt }).from(reviews).all(),
    cardRows,
  );
  const { dailyNewLimit } = getSettings(db);
  return dueCounts(statsCards(queuedCards(cardRows)), reviewRows, now, dailyNewLimit).due;
}

export function getShellView(screen: Screen, now = new Date(), db: Db = getDb()): ShellView {
  return { screen, due: getDue(now, db) };
}


export function getSettingsView(now = new Date(), db: Db = getDb()): SettingsView {
  ensureStartup(db);
  const settings = getSettings(db);
  const cardRows = db.select().from(cards).all();
  const queue = queuedCards(cardRows);
  const reviewRows = visibleReviews(
    db.select({ cardId: reviews.cardId, reviewedAt: reviews.reviewedAt }).from(reviews).all(),
    cardRows,
  );
  const stats = statsCards(queue);
  const counts = dueCounts(stats, reviewRows, now, settings.dailyNewLimit);
  const eligibleNew = stats.filter((card) => card.status === 'adopted' && (card.state ?? 0) === 0).length;
  const learnedNewToday = newCardsFirstRatedToday(reviewRows, now);
  const effectiveModelId = resolveModelId(settings.modelId);
  return {
    theme: settings.theme,
    fontScale: settings.fontScale,
    dailyNewLimit: settings.dailyNewLimit,
    dailyNewDraft: String(settings.dailyNewLimit),
    dailyNewError: '',
    maxIntervalDays: settings.maxIntervalDays,
    modelId: effectiveModelId,
    modelDraft: effectiveModelId,
    modelFetch: 'idle',
    modelOptions: [...MODEL_PRESETS],
    modelHintKind: 'idle',
    modelHintError: '',
    status: '',
    statusText: t('settings.status.idle'),
    feedbackText: '',
    today: {
      due: counts.due,
      reviewDue: counts.reviewDue,
      learnedNewToday,
      eligibleNew,
    },
    presets: [...MODEL_PRESETS],
    models: [],
  };
}

export function getTodayView(now = new Date(), db: Db = getDb()): TodayView {
  ensureStartup(db);
  const sourceRows = listSources(db);
  const cardRows = db.select().from(cards).all();
  const visible = visibleCards(cardRows);
  const queue = queuedCards(cardRows);
  const reviewRows = visibleReviews(
    db.select({ cardId: reviews.cardId, reviewedAt: reviews.reviewedAt }).from(reviews).all(),
    cardRows,
  );
  const stats = statsCards(queue);
  const { dailyNewLimit } = getSettings(db);
  const counts = dueCounts(stats, reviewRows, now, dailyNewLimit);
  const { streak, heat } = streakAndHeat(reviewRows, now);
  return {
    now: now.toISOString(),
    hasSources: sourceRows.length > 0,
    due: counts.due,
    reviewDue: counts.reviewDue,
    newToday: counts.newToday,
    dueTomorrow: counts.dueTomorrow,
    streak,
    heat,
    forecast: forecastCounts(stats, reviewRows, now, dailyNewLimit),
    decks: deckSummaries(db, visible, sourceRows),
    recent: sourceRows.slice(0, 3).map((row) => sourceSummary(row)),
    ...(markedCount(cardRows) > 0 ? { marked: markedCount(cardRows) } : {}),
  };
}

export function getLibraryView(db: Db = getDb()): LibraryView {
  ensureStartup(db);
  const sourceRows = listSources(db);
  const cardRows = visibleCards(db.select().from(cards).all());
  const deckRows = listDecks(db);
  const summaries = deckSummaries(db, cardRows, sourceRows);
  const ownBySource = new Map<string, number>();
  for (const card of cardRows) {
    if (card.kind !== 'own') continue;
    ownBySource.set(card.sourceId, (ownBySource.get(card.sourceId) ?? 0) + 1);
  }
  const groups = deckRows
    .map((deck) => {
      const own = sourceRows.filter((source) => source.deckId === deck.id);
      return {
        deck: summaries.find((summary) => summary.id === deck.id)!,
        sources: own.map((source) => sourceSummary(source, ownBySource.get(source.id) ?? 0)),
      };
    })
    .filter((group) => group.sources.length > 0);
  return { sourceCount: sourceRows.length, decks: summaries, groups };
}

export function getLessonView(sourceId: string, view: 'read' | 'cheat', db: Db = getDb()): LessonView | null {
  ensureStartup(db);
  const source = getSource(sourceId, db);
  if (!source) return null;
  const deck = source.deckId ? db.select().from(decks).all().find((row) => row.id === source.deckId) : undefined;
  const lesson = getLesson(sourceId, db);
  const sectionRows = lesson?.sections ?? [];
  const cardRows = db
    .select()
    .from(cards)
    .where(inArray(cards.status, ['adopted', 'pending']))
    .all()
    .filter((card) => card.sourceId === sourceId && card.deletedAt === null);
  const bySection = new Map<string, Card[]>();
  for (const card of cardRows) {
    if (!card.lessonSectionId) continue;
    const bucket = bySection.get(card.lessonSectionId) ?? [];
    bucket.push(card);
    bySection.set(card.lessonSectionId, bucket);
  }
  const active = activeFollowupStates(cardRows);
  const sections = sectionRows
    .map((section) => {
      const own = (bySection.get(section.id) ?? []).toSorted((a, b) => a.idx - b.idx);
      return {
        id: section.id,
        title: section.title,
        count: own.length,
        cards: own.map((card) => cardView(card, masteryLevel(card), followupStatesFor(card, active))),
      };
    })
    .filter((section) => section.cards.length > 0);

  return {
    sourceId: source.id,
    deck: deck?.name ?? '',
    title: source.title,
    origin: source.kind === 'pdf' ? source.title : source.kind === 'web' ? source.url ?? '' : '',
    kind: source.kind,
    url: source.url ?? undefined,
    material: source.material ?? 'article',
    importedOn: localDate(source.createdAt),
    view,
    summary: lesson?.summary ?? ['', '', ''],
    mastery: levelCounts(cardRows),
    sections,
  };
}

export interface ReviewQueueResult {
  queue: ReviewCard[];
  nextDue: number;
  due: number;
  srs: Record<string, {
    createdAt: string;
    due: string | null;
    stability: number | null;
    difficultyFsrs: number | null;
    elapsedDays: number | null;
    scheduledDays: number | null;
    learningSteps: number | null;
    reps: number | null;
    lapses: number | null;
    state: number | null;
    lastReview: string | null;
  }>;
}

export function getReviewQueue(now = new Date(), db: Db = getDb(), remainingIds?: readonly string[]): ReviewQueueResult {
  ensureStartup(db);
  const cardRows = db
    .select()
    .from(cards)
    .where(inArray(cards.status, ['adopted', 'pending']))
    .all()
    .filter((card) => card.deletedAt === null && inSchedule(card));
  const allCards = db.select().from(cards).all();
  const activeRows = activeCards(allCards);
  const reviewRows = visibleReviews(
    db.select({ cardId: reviews.cardId, reviewedAt: reviews.reviewedAt }).from(reviews).all(),
    allCards,
  );
  const sourceRows = listSources(db);
  const sourceById = new Map(sourceRows.map((source) => [source.id, source]));
  const deckRows = listDecks(db);
  const deckById = new Map(deckRows.map((deck) => [deck.id, deck]));
  const sectionRows = db.select().from(lessonSections).all();
  const sectionById = new Map(sectionRows.map((section) => [section.id, section]));
  const { dailyNewLimit } = getSettings(db);

  const queueIds = remainingIds ?? buildReviewQueue(
    cardRows.map((card) => ({
      id: card.id,
      status: card.status,
      state: card.state,
      due: card.due,
      createdAt: card.createdAt,
      sourceId: card.sourceId,
      sourceCreatedAt: sourceById.get(card.sourceId)?.createdAt ?? card.createdAt,
      idx: card.idx,
      own: card.kind === 'own',
    })),
    reviewRows,
    now,
    dailyNewLimit,
  ).map((card) => card.id);

  const byId = new Map(cardRows.map((card) => [card.id, card]));
  const active = activeFollowupStates(activeRows);
  const cardsOut: ReviewCard[] = [];
  const srs: ReviewQueueResult['srs'] = {};
  for (const id of queueIds) {
    const card = byId.get(id);
    if (!card || card.status !== 'adopted') continue;
    const source = sourceById.get(card.sourceId);
    const deck = source?.deckId ? deckById.get(source.deckId) : undefined;
    const section = card.lessonSectionId ? sectionById.get(card.lessonSectionId) : undefined;
    cardsOut.push({
      ...cardView(card, masteryLevel(card), followupStatesFor(card, active)),
      sourceId: card.sourceId,
      deck: deck?.name ?? '',
      section: section?.title ?? card.whereTitle ?? '',
      sourceTitle: source?.title ?? '',
    });
    srs[card.id] = {
      createdAt: card.createdAt,
      due: card.due,
      stability: card.stability,
      difficultyFsrs: card.difficultyFsrs,
      elapsedDays: card.elapsedDays,
      scheduledDays: card.scheduledDays,
      learningSteps: card.learningSteps,
      reps: card.reps,
      lapses: card.lapses,
      state: card.state,
      lastReview: card.lastReview,
    };
  }

  const counts = dueCounts(statsCards(cardRows), reviewRows, now, dailyNewLimit);
  return { queue: cardsOut, nextDue: counts.dueTomorrow, srs, due: counts.due };
}

function markedCount(rows: Card[]): number {
  return rows.filter((card) =>
    card.status === 'adopted' && card.markedAt !== null && card.pausedAt === null && card.deletedAt === null).length;
}

/** IF-10: all waiting cards, oldest mark first, same time by card ID. */
export function getMarkedCards(db: Db = getDb()): ReviewCard[] {
  ensureStartup(db);
  const cardRows = db
    .select()
    .from(cards)
    .where(and(eq(cards.status, 'adopted'), isNotNull(cards.markedAt)))
    .orderBy(asc(cards.markedAt), asc(cards.id))
    .all()
    .filter((card) => card.pausedAt === null && card.deletedAt === null && card.markedAt !== null);
  if (cardRows.length === 0) return [];
  const allCards = db.select().from(cards).all();
  const active = activeFollowupStates(activeCards(allCards));
  const sourceRows = listSources(db);
  const sourceById = new Map(sourceRows.map((source) => [source.id, source]));
  const deckById = new Map(listDecks(db).map((deck) => [deck.id, deck]));
  const sectionById = new Map(db.select().from(lessonSections).all().map((section) => [section.id, section]));
  return cardRows.map((card) => {
    const source = sourceById.get(card.sourceId);
    const deck = source?.deckId ? deckById.get(source.deckId) : undefined;
    const section = card.lessonSectionId ? sectionById.get(card.lessonSectionId) : undefined;
    return {
      ...cardView(card, masteryLevel(card), followupStatesFor(card, active)),
      sourceId: card.sourceId,
      deck: deck?.name ?? '',
      section: section?.title ?? card.whereTitle ?? '',
      sourceTitle: source?.title ?? '',
    };
  });
}
