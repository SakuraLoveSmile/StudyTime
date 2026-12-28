import type { StoredStep } from '../srs/review-session-types';
import { sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { LogLine, Material } from '@/lib/view/types';

export type SourceKind = 'web' | 'pdf' | 'text';
export type SourceStatus = 'running' | 'failed' | 'review' | 'ready';
export interface SourceOptions {
  deck: string | 'auto';
  kind: 'auto' | Material;
  size: 'small' | 'standard' | 'large';
}

export const decks = sqliteTable('decks', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull().unique(),
  createdAt: text('created_at').notNull(),
});

export const sources = sqliteTable(
  'sources',
  {
    id: text('id').primaryKey(),
    deckId: text('deck_id').references(() => decks.id),
    kind: text('kind', { enum: ['web', 'pdf', 'text'] }).notNull(),
    title: text('title').notNull(),
    url: text('url'),
    fileName: text('file_name'),
    material: text('material', { enum: ['qa', 'article'] }),
    status: text('status', { enum: ['running', 'failed', 'review', 'ready'] }).notNull(),
    failReason: text('fail_reason', { enum: [
      'noKey',
      'login',
      'unreachable',
      'tooLarge',
      'scanned',
      'thin',
      'api',
      'empty',
      'unexpected',
    ] }),
    progress: integer('progress').notNull().default(0),
    page: integer('page'),
    pages: integer('pages'),
    options: text('options', { mode: 'json' }).$type<SourceOptions>(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('sources_created_at_idx').on(table.createdAt)],
);

export const sourceTexts = sqliteTable('source_texts', {
  sourceId: text('source_id')
    .primaryKey()
    .references(() => sources.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  chars: integer('chars').notNull(),
});

export const sourceSections = sqliteTable(
  'source_sections',
  {
    id: text('id').primaryKey(),
    sourceId: text('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    idx: integer('idx').notNull(),
    title: text('title').notNull(),
    start: integer('start').notNull(),
    end: integer('end').notNull(),
    pageStart: integer('page_start'),
    pageEnd: integer('page_end'),
  },
  (table) => [index('source_sections_source_idx_idx').on(table.sourceId, table.idx)],
);

export const runs = sqliteTable('runs', {
  id: text('id').primaryKey(),
  sourceId: text('source_id')
    .notNull()
    .references(() => sources.id, { onDelete: 'cascade' }),
  startedAt: text('started_at').notNull(),
  finishedAt: text('finished_at'),
  status: text('status', { enum: ['running', 'done', 'failed'] }).notNull(),
  kind: text('kind', { enum: ['import', 'browser'] }).notNull().default('import'),
  /** P1-06: set atomically when the one browser attempt of this failed import starts. */
  browserAttemptedAt: text('browser_attempted_at'),
  log: text('log', { mode: 'json' }).$type<LogLine[]>().notNull().default([]),
  seconds: real('seconds'),
  costUsd: real('cost_usd'),
  usage: text('usage', { mode: 'json' }).$type<Record<string, unknown>>(),
});

export const lessons = sqliteTable('lessons', {
  sourceId: text('source_id')
    .primaryKey()
    .references(() => sources.id, { onDelete: 'cascade' }),
  summary: text('summary', { mode: 'json' }).$type<[string, string, string]>().notNull(),
});

export const lessonSections = sqliteTable(
  'lesson_sections',
  {
    id: text('id').primaryKey(),
    sourceId: text('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    idx: integer('idx').notNull(),
    title: text('title').notNull(),
  },
  (table) => [index('lesson_sections_source_idx_idx').on(table.sourceId, table.idx)],
);

export const cards = sqliteTable(
  'cards',
  {
    id: text('id').primaryKey(),
    sourceId: text('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    lessonSectionId: text('lesson_section_id').references(() => lessonSections.id, { onDelete: 'set null' }),
    idx: integer('idx').notNull(),
    q: text('q').notNull(),
    one: text('one').notNull(),
    pts: text('pts', { mode: 'json' }).$type<string[]>().notNull(),
    deep: text('deep').notNull(),
    followups: text('followups', { mode: 'json' }).$type<string[]>().notNull(),
    difficulty: integer('difficulty').notNull(),
    kind: text('kind', { enum: ['qa', 'fact', 'own'] }).notNull(),
    quote: text('quote').notNull(),
    quoteBefore: text('quote_before').notNull().default(''),
    quoteAfter: text('quote_after').notNull().default(''),
    quoteVerified: integer('quote_verified', { mode: 'boolean' }).notNull().default(false),
    whereKind: text('where_kind', { enum: ['section', 'page'] }).notNull(),
    whereN: integer('where_n'),
    whereTitle: text('where_title'),
    wherePage: integer('where_page'),
    status: text('status', { enum: ['pending', 'adopted', 'discarded'] }).notNull(),
    createdAt: text('created_at').notNull(),
    editedAt: text('edited_at'),
    followupKey: text('followup_key'),
    pausedAt: text('paused_at'),
    deletedAt: text('deleted_at'),
    markedAt: text('marked_at'),
    adoptedAt: text('adopted_at'),
    due: text('due'),
    stability: real('stability'),
    difficultyFsrs: real('difficulty_fsrs'),
    elapsedDays: integer('elapsed_days'),
    scheduledDays: integer('scheduled_days'),
    learningSteps: integer('learning_steps'),
    reps: integer('reps'),
    lapses: integer('lapses'),
    state: integer('state'),
    lastReview: text('last_review'),
  },
  (table) => [
    index('cards_source_status_idx').on(table.sourceId, table.status),
    index('cards_status_due_idx').on(table.status, table.due),
    uniqueIndex('cards_followup_key_idx').on(table.sourceId, table.followupKey)
      .where(sql`${table.followupKey} is not null and ${table.status} <> 'discarded' and ${table.deletedAt} is null`),
  ],
);

export const settings = sqliteTable('settings', {
  id: integer('id').primaryKey(),
  theme: text('theme', { enum: ['system', 'light', 'dark'] }).notNull().default('system'),
  fontScale: real('font_scale').notNull().default(1),
  dailyNewLimit: integer('daily_new_limit').notNull().default(20),
  maxIntervalDays: integer('max_interval_days').notNull().default(365),
  modelId: text('model_id'),
  updatedAt: text('updated_at').notNull(),
});

/** At most one active review queue per browser; keys are digests of opaque cookies. */
export const reviewSessions = sqliteTable('review_sessions', {
  browserDigest: text('browser_digest').primaryKey(),
  sessionId: text('session_id').notNull(),
  day: text('day').notNull(),
  queue: text('queue', { mode: 'json' }).$type<string[]>().notNull(),
  cursor: integer('cursor').notNull(),
  revision: integer('revision').notNull(),
  firstRatings: text('first_ratings', { mode: 'json' }).$type<[string, number][]>().notNull(),
  lastStep: text('last_step', { mode: 'json' }).$type<StoredStep | null>(),
});

export const reviews = sqliteTable(
  'reviews',
  {
    id: text('id').primaryKey(),
    cardId: text('card_id')
      .notNull()
      .references(() => cards.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(),
    reviewedAt: text('reviewed_at').notNull(),
    state: integer('state'),
    due: text('due'),
    stability: real('stability'),
    difficulty: real('difficulty'),
    elapsedDays: integer('elapsed_days'),
    lastElapsedDays: integer('last_elapsed_days'),
    scheduledDays: integer('scheduled_days'),
    review: text('review'),
  },
  (table) => [index('reviews_reviewed_at_idx').on(table.reviewedAt)],
);

export type Deck = typeof decks.$inferSelect;
export type Source = typeof sources.$inferSelect;
export type SourceSection = typeof sourceSections.$inferSelect;
export type Run = typeof runs.$inferSelect;
export type LessonSection = typeof lessonSections.$inferSelect;
export type Card = typeof cards.$inferSelect;
export type SettingsRow = typeof settings.$inferSelect;
