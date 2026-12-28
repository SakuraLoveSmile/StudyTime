import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { deckNameValid, nameKey } from '@/lib/derive/deck-name';
import { nonWhitespaceChars } from '@/lib/ingest/normalize';
import {
  DEFAULT_SETTINGS,
  parseSettingsPatch,
  type FontScale,
  type MaxIntervalDays,
  type SettingsField,
  type SettingsValues,
} from '@/lib/settings/schema';
import { newCardFields } from '@/lib/srs/scheduler';
import type { FailReason, LogLine, Material, Where } from '@/lib/view/types';
import { getDb, nowIso, type Db } from './client';
import {
  cards,
  decks,
  lessonSections,
  lessons,
  reviews,
  runs,
  settings,
  sourceSections,
  sourceTexts,
  sources,
  type Card,
  type Deck,
  type LessonSection,
  type Run,
  type Source,
  type SourceKind,
  type SourceOptions,
  type SourceSection,
  type SourceStatus,
} from './schema';

export { nameKey };

export class DeckNameConflictError extends Error {
  constructor() {
    super('deck name conflict');
    this.name = 'DeckNameConflictError';
  }
}

export function getOrCreateDeck(name: string, db: Db = getDb()): Deck {
  const key = nameKey(name);
  const existing = db.select().from(decks).where(eq(decks.nameKey, key)).get();
  if (existing) return existing;
  const row: Deck = { id: randomUUID(), name: name.trim(), nameKey: key, createdAt: nowIso() };
  db.insert(decks).values(row).run();
  return row;
}

export function listDecks(db: Db = getDb()): Deck[] {
  return db
    .select()
    .from(decks)
    .orderBy(decks.createdAt, sql`decks.rowid`)
    .all();
}

export type SettingsUpdateResult =
  | { ok: true; settings: SettingsValues }
  | { ok: false; field: SettingsField; reason: 'invalid' };

/** Read the singleton settings row; absent row returns defaults without writing. */
export function getSettings(db: Db = getDb()): SettingsValues {
  const row = db.select().from(settings).where(eq(settings.id, 1)).get();
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    theme: row.theme,
    fontScale: row.fontScale as FontScale,
    dailyNewLimit: row.dailyNewLimit,
    maxIntervalDays: row.maxIntervalDays as MaxIntervalDays,
    modelId: row.modelId ?? null,
  };
}

function writeSettings(values: SettingsValues, db: Db): SettingsValues {
  const updatedAt = nowIso();
  const row = { id: 1, ...values, updatedAt };
  db.insert(settings).values(row).onConflictDoUpdate({
    target: settings.id,
    set: {
      theme: row.theme,
      fontScale: row.fontScale,
      dailyNewLimit: row.dailyNewLimit,
      maxIntervalDays: row.maxIntervalDays,
      modelId: row.modelId,
      updatedAt,
    },
  }).run();
  return { ...values };
}

/** Merge one validated patch into the singleton row; invalid patches leave the database untouched. */
export function updateSettings(patch: unknown, db: Db = getDb()): SettingsUpdateResult {
  const parsed = parseSettingsPatch(patch);
  if (!parsed.ok) return { ok: false, field: parsed.field, reason: parsed.reason };
  const current = getSettings(db);
  const merged: SettingsValues = { ...current, ...parsed.patch };
  writeSettings(merged, db);
  return { ok: true, settings: merged };
}

/** Persist a complete validated settings snapshot (used for sequenced resets that preserve newer fields). */
export function replaceSettings(values: SettingsValues, db: Db = getDb()): SettingsValues {
  return writeSettings({ ...values }, db);
}

/** Restore all five settings to defaults, including clearing the model override. */
export function resetSettings(db: Db = getDb()): SettingsValues {
  return writeSettings({ ...DEFAULT_SETTINGS }, db);
}

export interface NewSource {
  id?: string;
  deckId?: string | null;
  kind: SourceKind;
  title: string;
  url?: string | null;
  fileName?: string | null;
  material?: Material | null;
  status?: SourceStatus;
  failReason?: FailReason | null;
  progress?: number;
  page?: number | null;
  pages?: number | null;
  options?: SourceOptions | null;
  createdAt?: string;
}

export function createSource(input: NewSource, db: Db = getDb()): Source {
  const row: Source = {
    id: input.id ?? randomUUID(),
    deckId: input.deckId ?? null,
    kind: input.kind,
    title: input.title,
    url: input.url ?? null,
    fileName: input.fileName ?? null,
    material: input.material ?? null,
    status: input.status ?? 'running',
    failReason: input.failReason ?? null,
    progress: input.progress ?? 0,
    page: input.page ?? null,
    pages: input.pages ?? null,
    options: input.options ?? null,
    createdAt: input.createdAt ?? nowIso(),
  };
  db.insert(sources).values(row).run();
  return row;
}

export type SourcePatch = Partial<Omit<NewSource, 'id' | 'kind'>>;

export function updateSource(id: string, patch: SourcePatch, db: Db = getDb()): Source {
  db.update(sources).set(patch).where(eq(sources.id, id)).run();
  const row = getSource(id, db);
  if (!row) throw new Error(`source not found: ${id}`);
  return row;
}

export interface NewSection {
  title: string;
  start: number;
  end: number;
  pageStart?: number | null;
  pageEnd?: number | null;
}

/** 覆盖保存提取后的原文与分节，chars 记非空白字符数（SPEC §5.7）。 */
export function saveSourceText(
  sourceId: string,
  text: string,
  sections: NewSection[],
  db: Db = getDb(),
): SourceSection[] {
  return db.transaction((tx) => {
    tx.delete(sourceSections).where(eq(sourceSections.sourceId, sourceId)).run();
    tx.delete(sourceTexts).where(eq(sourceTexts.sourceId, sourceId)).run();
    tx.insert(sourceTexts).values({ sourceId, text, chars: nonWhitespaceChars(text) }).run();
    if (sections.length === 0) return [];
    const rows: SourceSection[] = sections.map((section, index) => ({
      id: randomUUID(),
      sourceId,
      idx: index + 1,
      title: section.title,
      start: section.start,
      end: section.end,
      pageStart: section.pageStart ?? null,
      pageEnd: section.pageEnd ?? null,
    }));
    tx.insert(sourceSections).values(rows).run();
    return rows;
  });
}

export function getSourceText(sourceId: string, db: Db = getDb()): { text: string; chars: number } | null {
  const row = db.select().from(sourceTexts).where(eq(sourceTexts.sourceId, sourceId)).get();
  return row ? { text: row.text, chars: row.chars } : null;
}

export function startRun(sourceId: string, db: Db = getDb(), kind: 'import' | 'browser' = 'import'): Run {
  const row: Run = {
    id: randomUUID(),
    sourceId,
    startedAt: nowIso(),
    finishedAt: null,
    status: 'running',
    kind,
    browserAttemptedAt: null,
    log: [],
    seconds: null,
    costUsd: null,
    usage: null,
  };
  db.insert(runs).values(row).run();
  return row;
}

export function getRun(id: string, db: Db = getDb()): Run | null {
  return db.select().from(runs).where(eq(runs.id, id)).get() ?? null;
}

/** Atomically consume the single browser attempt allowed for one failed ordinary run. */
export function claimBrowserAttempt(runId: string, db: Db = getDb()): boolean {
  const result = db
    .update(runs)
    .set({ browserAttemptedAt: nowIso() })
    .where(and(
      eq(runs.id, runId),
      eq(runs.status, 'failed'),
      eq(runs.kind, 'import'),
      isNull(runs.browserAttemptedAt),
    ))
    .run() as { changes: number };
  return result.changes === 1;
}

export function appendRunLog(runId: string, line: LogLine, db: Db = getDb()): Run {
  return db.transaction((tx) => {
    const run = tx.select().from(runs).where(eq(runs.id, runId)).get();
    if (!run) throw new Error(`run not found: ${runId}`);
    const log = [...run.log, line];
    tx.update(runs).set({ log }).where(eq(runs.id, runId)).run();
    return { ...run, log };
  });
}

export interface RunResult {
  status: 'done' | 'failed';
  seconds: number;
  costUsd?: number | null;
  usage?: Record<string, unknown> | null;
  log?: LogLine[];
  finishedAt?: string;
}

export function finishRun(runId: string, result: RunResult, db: Db = getDb()): Run {
  const patch = {
    status: result.status,
    finishedAt: result.finishedAt ?? nowIso(),
    seconds: result.seconds,
    costUsd: result.costUsd ?? null,
    usage: result.usage ?? null,
    ...(result.log ? { log: result.log } : {}),
  };
  db.update(runs).set(patch).where(eq(runs.id, runId)).run();
  const row = db.select().from(runs).where(eq(runs.id, runId)).get();
  if (!row) throw new Error(`run not found: ${runId}`);
  return row;
}

export function getLatestRun(sourceId: string, db: Db = getDb()): Run | null {
  return (
    db
      .select()
      .from(runs)
      .where(eq(runs.sourceId, sourceId))
      .orderBy(desc(runs.startedAt), desc(sql`runs.rowid`))
      .get() ?? null
  );
}

export interface NewDraft {
  q: string;
  one: string;
  pts: string[];
  deep: string;
  followups: string[];
  difficulty: 1 | 2 | 3;
  kind: 'qa' | 'fact';
  quote: string;
  quoteBefore?: string;
  quoteAfter?: string;
  quoteVerified: boolean;
  where: Where;
  lessonSectionId?: string | null;
}

/** 写入待审草稿；序号按传入顺序，从 1 开始。 */
export function insertDrafts(sourceId: string, drafts: NewDraft[], db: Db = getDb()): Card[] {
  if (drafts.length === 0) return [];
  const createdAt = nowIso();
  const rows: Card[] = drafts.map((draft, index) => ({
    id: randomUUID(),
    sourceId,
    lessonSectionId: draft.lessonSectionId ?? null,
    idx: index + 1,
    q: draft.q,
    one: draft.one,
    pts: draft.pts,
    deep: draft.deep,
    followups: draft.followups,
    difficulty: draft.difficulty,
    kind: draft.kind,
    quote: draft.quote,
    quoteBefore: draft.quoteBefore ?? '',
    quoteAfter: draft.quoteAfter ?? '',
    quoteVerified: draft.quoteVerified,
    whereKind: draft.where.kind,
    whereN: draft.where.kind === 'section' ? draft.where.n : null,
    whereTitle: draft.where.kind === 'section' ? draft.where.title : null,
    wherePage: draft.where.kind === 'page' ? draft.where.page : null,
    status: 'pending',
    createdAt,
    editedAt: null,
    followupKey: null,
    pausedAt: null,
    deletedAt: null,
    markedAt: null,
    adoptedAt: null,
    due: null,
    stability: null,
    difficultyFsrs: null,
    elapsedDays: null,
    scheduledDays: null,
    learningSteps: null,
    reps: null,
    lapses: null,
    state: null,
    lastReview: null,
  }));
  db.insert(cards).values(rows).run();
  return rows;
}

export function getCard(id: string, db: Db = getDb()): Card | null {
  return db.select().from(cards).where(eq(cards.id, id)).get() ?? null;
}


export function setCardPaused(cardId: string, paused: boolean, db: Db = getDb()): Card | null {
  const result = db
    .update(cards)
    .set({ pausedAt: paused ? nowIso() : null, ...(paused ? { markedAt: null } : {}) })
    .where(and(eq(cards.id, cardId), eq(cards.status, 'adopted'), isNull(cards.deletedAt)))
    .run() as { changes: number };
  if (result.changes === 0) return null;
  return getCard(cardId, db);
}

/** Soft-delete an adopted card; reviews stay in the database but are hidden by view queries. */
export function softDeleteCard(sourceId: string, cardId: string, db: Db = getDb()): Card | null {
  const result = db
    .update(cards)
    .set({ deletedAt: nowIso(), markedAt: null })
    .where(and(
      eq(cards.sourceId, sourceId),
      eq(cards.id, cardId),
      eq(cards.status, 'adopted'),
      isNull(cards.deletedAt),
    ))
    .run() as { changes: number };
  if (result.changes === 0) return null;
  return getCard(cardId, db);
}

export interface AdoptedCardEdit {
  q: string;
  one: string;
  pts: string[];
  deep: string;
  quote: string;
  quoteBefore: string;
  quoteAfter: string;
  quoteVerified: boolean;
  editedAt: string;
}

export interface NewOwnCard {
  id: string;
  sourceId: string;
  lessonSectionId: string;
  where: { n: number; title: string };
  q: string;
  one: string;
  pts: string[];
  deep: string;
  now: Date;
}

/** Set or clear the mark of an adopted, non-deleted, non-paused card. */
export function setCardMarked(cardId: string, markedAt: string | null, db: Db = getDb()): Card | null {
  const card = getCard(cardId, db);
  if (!card || card.status !== 'adopted' || card.deletedAt !== null) return null;
  if (markedAt !== null && card.pausedAt !== null) return null;
  const result = db
    .update(cards)
    .set({ markedAt })
    .where(and(eq(cards.id, cardId), eq(cards.status, 'adopted'), isNull(cards.deletedAt)))
    .run() as { changes: number };
  if (result.changes === 0) return null;
  return getCard(cardId, db);
}

/** Save the content of an adopted card and end its waiting; returns null when it cannot be written. */
export function updateAdoptedCard(cardId: string, edit: AdoptedCardEdit, db: Db = getDb()): Card | null {
  const result = db
    .update(cards)
    .set({ ...edit, markedAt: null })
    .where(and(eq(cards.id, cardId), eq(cards.status, 'adopted'), isNull(cards.deletedAt)))
    .run() as { changes: number };
  if (result.changes === 0) return null;
  return getCard(cardId, db);
}

/** Insert a card of one's own at the end of its source, or overwrite the same one on a retry. */
export function saveOwnCard(card: NewOwnCard, db: Db = getDb()): Card {
  const existing = getCard(card.id, db);
  if (existing) {
    if (existing.kind !== 'own' || existing.deletedAt !== null || existing.sourceId !== card.sourceId) {
      throw new Error('card id belongs to another card');
    }
    const updated = updateAdoptedCard(card.id, {
      q: card.q,
      one: card.one,
      pts: card.pts,
      deep: card.deep,
      quote: '',
      quoteBefore: '',
      quoteAfter: '',
      quoteVerified: false,
      editedAt: card.now.toISOString(),
    }, db);
    if (!updated) throw new Error('own card not writable');
    db.update(cards)
      .set({
        lessonSectionId: card.lessonSectionId,
        whereKind: 'section',
        whereN: card.where.n,
        whereTitle: card.where.title,
        wherePage: null,
      })
      .where(eq(cards.id, card.id))
      .run();
    return getCard(card.id, db) ?? updated;
  }
  const max = db
    .select({ idx: sql<number>`max(${cards.idx})` })
    .from(cards)
    .where(eq(cards.sourceId, card.sourceId))
    .get();
  const iso = card.now.toISOString();
  const fields = newCardFields(card.now);
  const row: Card = {
    id: card.id,
    sourceId: card.sourceId,
    lessonSectionId: card.lessonSectionId,
    idx: (max?.idx ?? 0) + 1,
    q: card.q,
    one: card.one,
    pts: card.pts,
    deep: card.deep,
    followups: [],
    difficulty: 1,
    kind: 'own',
    quote: '',
    quoteBefore: '',
    quoteAfter: '',
    quoteVerified: false,
    whereKind: 'section',
    whereN: card.where.n,
    whereTitle: card.where.title,
    wherePage: null,
    status: 'adopted',
    createdAt: iso,
    editedAt: null,
    followupKey: null,
    pausedAt: null,
    deletedAt: null,
    markedAt: null,
    adoptedAt: iso,
    due: fields.due,
    stability: fields.stability,
    difficultyFsrs: fields.difficultyFsrs,
    elapsedDays: null,
    scheduledDays: fields.scheduledDays,
    learningSteps: fields.learningSteps,
    reps: fields.reps,
    lapses: fields.lapses,
    state: fields.state,
    lastReview: fields.lastReview,
  };
  db.insert(cards).values(row).run();
  return row;
}

/** Rename the whole deck; name_key must stay unique (P0 §5.8). */
export function renameDeck(deckId: string, name: string, db: Db = getDb()): Deck {
  const trimmed = name.trim();
  if (!deckNameValid(trimmed)) throw new Error('invalid deck name');
  const deck = db.select().from(decks).where(eq(decks.id, deckId)).get();
  if (!deck) throw new Error('deck not found');
  const key = nameKey(trimmed);
  const conflict = db
    .select()
    .from(decks)
    .where(and(eq(decks.nameKey, key), ne(decks.id, deckId)))
    .get();
  if (conflict) throw new DeckNameConflictError();
  if (deck.name === trimmed && deck.nameKey === key) return deck;
  try {
    db.update(decks).set({ name: trimmed, nameKey: key }).where(eq(decks.id, deckId)).run();
  } catch (error) {
    if ((error as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') throw new DeckNameConflictError();
    throw error;
  }
  const updated = db.select().from(decks).where(eq(decks.id, deckId)).get();
  if (!updated) throw new Error('deck not found');
  return updated;
}

/** Move one non-running source to another existing deck; cards and due dates are untouched. */
export function moveSource(sourceId: string, deckId: string, db: Db = getDb()): Source {
  const source = getSource(sourceId, db);
  if (!source) throw new Error('source not found');
  if (source.status === 'running') throw new Error('source is running');
  const deck = db.select().from(decks).where(eq(decks.id, deckId)).get();
  if (!deck) throw new Error('deck not found');
  if (source.deckId === deckId) return source;
  db.update(sources).set({ deckId }).where(eq(sources.id, sourceId)).run();
  return getSource(sourceId, db) ?? source;
}

/**
 * Hard-delete a source and its child rows in one transaction (P0 FK cascades),
 * then remove data/files/<sourceId>.pdf when present. Running sources are refused.
 */
export function deleteSource(
  sourceId: string,
  db: Db = getDb(),
  filesDir = join(process.cwd(), 'data', 'files'),
): Source {
  const source = getSource(sourceId, db);
  if (!source) throw new Error('source not found');
  if (source.status === 'running') throw new Error('source is running');
  db.transaction((tx) => {
    const owned = tx.select({ id: cards.id }).from(cards).where(eq(cards.sourceId, sourceId)).all();
    const ids = owned.map((card) => card.id);
    if (ids.length > 0) tx.delete(reviews).where(inArray(reviews.cardId, ids)).run();
    tx.delete(cards).where(eq(cards.sourceId, sourceId)).run();
    tx.delete(lessonSections).where(eq(lessonSections.sourceId, sourceId)).run();
    tx.delete(lessons).where(eq(lessons.sourceId, sourceId)).run();
    tx.delete(sourceSections).where(eq(sourceSections.sourceId, sourceId)).run();
    tx.delete(sourceTexts).where(eq(sourceTexts.sourceId, sourceId)).run();
    tx.delete(runs).where(eq(runs.sourceId, sourceId)).run();
    tx.delete(sources).where(eq(sources.id, sourceId)).run();
  });
  if (source.kind === 'pdf') rmSync(join(filesDir, `${sourceId}.pdf`), { force: true });
  return source;
}

/** Active (pending or adopted) card for a follow-up key; discarded rows do not block regeneration. */
export function getFollowupCard(sourceId: string, followupKeyValue: string, db: Db = getDb()): Card | null {
  return db
    .select()
    .from(cards)
    .where(and(
      eq(cards.sourceId, sourceId),
      eq(cards.followupKey, followupKeyValue),
      ne(cards.status, 'discarded'),
      isNull(cards.deletedAt),
    ))
    .get() ?? null;
}

export interface NewFollowupDraft extends NewDraft {
  followupKey: string;
}

/** Insert one follow-up draft at the end of the source and put the source back into review, atomically. */
export function insertFollowupDraft(sourceId: string, draft: NewFollowupDraft, db: Db = getDb()): Card {
  return db.transaction((tx) => {
    const max = tx
      .select({ idx: sql<number>`max(${cards.idx})` })
      .from(cards)
      .where(eq(cards.sourceId, sourceId))
      .get();
    const row: Card = {
      id: randomUUID(),
      sourceId,
      lessonSectionId: draft.lessonSectionId ?? null,
      idx: (max?.idx ?? 0) + 1,
      q: draft.q,
      one: draft.one,
      pts: draft.pts,
      deep: draft.deep,
      followups: draft.followups,
      difficulty: draft.difficulty,
      kind: draft.kind,
      quote: draft.quote,
      quoteBefore: draft.quoteBefore ?? '',
      quoteAfter: draft.quoteAfter ?? '',
      quoteVerified: draft.quoteVerified,
      whereKind: draft.where.kind,
      whereN: draft.where.kind === 'section' ? draft.where.n : null,
      whereTitle: draft.where.kind === 'section' ? draft.where.title : null,
      wherePage: draft.where.kind === 'page' ? draft.where.page : null,
      status: 'pending',
      createdAt: nowIso(),
      editedAt: null,
      followupKey: draft.followupKey,
      pausedAt: null,
      deletedAt: null,
      markedAt: null,
      adoptedAt: null,
      due: null,
      stability: null,
      difficultyFsrs: null,
      elapsedDays: null,
      scheduledDays: null,
      learningSteps: null,
      reps: null,
      lapses: null,
      state: null,
      lastReview: null,
    };
    tx.insert(cards).values(row).run();
    tx.update(sources)
      .set({ status: 'review', failReason: null })
      .where(eq(sources.id, sourceId))
      .run();
    return row;
  });
}

export function discardPendingDrafts(sourceId: string, db: Db = getDb()): number {
  const result = db
    .update(cards)
    .set({ status: 'discarded' })
    .where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending')))
    .run() as { changes: number };
  return result.changes;
}

export interface PendingDraftEdit {
  q: string;
  one: string;
  pts: string[];
  deep: string;
  quote: string;
  quoteVerified: boolean;
  editedAt: string;
}

/** Edit one pending draft only; adopted/discarded cards are never touched. */
export function updatePendingDraft(
  sourceId: string,
  cardId: string,
  edit: PendingDraftEdit,
  db: Db = getDb(),
): Card | null {
  const result = db
    .update(cards)
    .set(edit)
    .where(and(eq(cards.sourceId, sourceId), eq(cards.id, cardId), eq(cards.status, 'pending')))
    .run() as { changes: number };
  if (result.changes === 0) return null;
  return db.select().from(cards).where(eq(cards.id, cardId)).get() ?? null;
}

/** 覆盖保存课程页：三句话总结与节列表；旧的节被替换，卡片上的节引用置空。 */
export function setLesson(
  sourceId: string,
  summary: [string, string, string],
  sections: { title: string }[],
  db: Db = getDb(),
): LessonSection[] {
  return db.transaction((tx) => {
    tx.delete(lessonSections).where(eq(lessonSections.sourceId, sourceId)).run();
    tx.delete(lessons).where(eq(lessons.sourceId, sourceId)).run();
    tx.insert(lessons).values({ sourceId, summary }).run();
    if (sections.length === 0) return [];
    const rows: LessonSection[] = sections.map((section, index) => ({
      id: randomUUID(),
      sourceId,
      idx: index + 1,
      title: section.title,
    }));
    tx.insert(lessonSections).values(rows).run();
    return rows;
  });
}

export function getLesson(
  sourceId: string,
  db: Db = getDb(),
): { summary: [string, string, string]; sections: LessonSection[] } | null {
  const lesson = db.select().from(lessons).where(eq(lessons.sourceId, sourceId)).get();
  if (!lesson) return null;
  const sections = db
    .select()
    .from(lessonSections)
    .where(eq(lessonSections.sourceId, sourceId))
    .orderBy(lessonSections.idx)
    .all();
  return { summary: lesson.summary, sections };
}

export interface SourceCounts {
  /** 采纳的卡 + 待审草稿（SPEC §5.18）。 */
  cards: number;
  /** 待审草稿。 */
  pending: number;
}

export function sourceCounts(sourceId: string, db: Db = getDb()): SourceCounts {
  const rows = db
    .select({ status: cards.status, count: sql<number>`count(*)` })
    .from(cards)
    .where(and(eq(cards.sourceId, sourceId), isNull(cards.deletedAt)))
    .groupBy(cards.status)
    .all();
  const pending = rows.find((row) => row.status === 'pending')?.count ?? 0;
  const adopted = rows.find((row) => row.status === 'adopted')?.count ?? 0;
  return { cards: adopted + pending, pending };
}

export type SourceListing = Source & SourceCounts;

/** 全部资料，新导入的在前，带 §5.18 的 cards / pending 计数。 */
export function listSources(db: Db = getDb()): SourceListing[] {
  const rows = db
    .select()
    .from(sources)
    .orderBy(desc(sources.createdAt), desc(sql`sources.rowid`))
    .all();
  const counted = db
    .select({ sourceId: cards.sourceId, status: cards.status, count: sql<number>`count(*)` })
    .from(cards)
    .where(and(inArray(cards.status, ['pending', 'adopted']), isNull(cards.deletedAt)))
    .groupBy(cards.sourceId, cards.status)
    .all();
  return rows.map((row) => {
    const mine = counted.filter((entry) => entry.sourceId === row.id);
    const pending = mine.find((entry) => entry.status === 'pending')?.count ?? 0;
    const adopted = mine.find((entry) => entry.status === 'adopted')?.count ?? 0;
    return { ...row, cards: adopted + pending, pending };
  });
}

export function getSource(id: string, db: Db = getDb()): Source | null {
  return db.select().from(sources).where(eq(sources.id, id)).get() ?? null;
}

/** 启动时收尾：进程里已没有活任务的来源改为失败（原因 unexpected）。 */
export function markInterruptedRuns(db: Db = getDb()): number {
  return db.transaction((tx) => {
    const finishedAt = nowIso();
    tx.update(runs)
      .set({ status: 'failed', finishedAt })
      .where(eq(runs.status, 'running'))
      .run();
    const result = tx
      .update(sources)
      .set({ status: 'failed', failReason: 'unexpected' })
      .where(eq(sources.status, 'running'))
      .run() as { changes: number };
    return result.changes;
  });
}