// @vitest-environment node
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema';
import { closeDatabase, openDatabase, type Db } from './client';

let dir = '';
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shixi-schema-'));
  db = openDatabase(join(dir, 'test.db'));
});

afterEach(() => {
  closeDatabase(db);
  rmSync(dir, { recursive: true, force: true });
});

function names(type: 'table' | 'index'): string[] {
  const rows = db.$client.prepare('select name from sqlite_master where type = ?').all(type) as { name: string }[];
  return rows.map((row) => row.name);
}

it('schema migrates an empty database into every table', () => {
  const tables = names('table');
  for (const table of [
    'decks',
    'sources',
    'source_texts',
    'source_sections',
    'runs',
    'lessons',
    'lesson_sections',
    'cards',
    'reviews',
    'review_sessions',
    'settings',
  ]) {
    expect(tables).toContain(table);
  }
  expect(names('index')).toEqual(
    expect.arrayContaining([
      'cards_source_status_idx',
      'cards_status_due_idx',
      'reviews_reviewed_at_idx',
      'sources_created_at_idx',
    ]),
  );
});

it('creates the settings singleton columns and applies every journaled migration', () => {
  const columns = db.$client.prepare('pragma table_info(settings)').all() as {
    name: string; notnull: number; dflt_value: string | null; pk: number;
  }[];
  expect(columns.map((column) => column.name)).toEqual([
    'id', 'theme', 'font_scale', 'daily_new_limit', 'max_interval_days', 'model_id', 'updated_at',
  ]);
  expect(columns.find((column) => column.name === 'id')).toMatchObject({ pk: 1 });
  expect(columns.find((column) => column.name === 'theme')).toMatchObject({ notnull: 1, dflt_value: "'system'" });
  expect(columns.find((column) => column.name === 'font_scale')).toMatchObject({ notnull: 1, dflt_value: '1' });
  expect(columns.find((column) => column.name === 'daily_new_limit')).toMatchObject({ notnull: 1, dflt_value: '20' });
  expect(columns.find((column) => column.name === 'max_interval_days')).toMatchObject({ notnull: 1, dflt_value: '365' });
  expect(columns.find((column) => column.name === 'model_id')).toMatchObject({ notnull: 0 });
  const journal = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')) as { entries: unknown[] };
  const applied = db.$client.prepare('select count(*) as count from "__drizzle_migrations"').get() as { count: number };
  expect(applied.count).toBe(journal.entries.length);
});

it('schema turns foreign keys on and enforces them', () => {
  expect(db.$client.pragma('foreign_keys', { simple: true })).toBe(1);
  expect(() =>
    db.$client
      .prepare(
        'insert into cards (id, source_id, idx, q, one, pts, deep, followups, difficulty, kind, quote, quote_verified, where_kind, status, created_at) values (?, ?, 1, ?, ?, ?, ?, ?, 1, ?, ?, 0, ?, ?, ?)',
      )
      .run('card-1', 'missing-source', 'q', 'one', '[]', 'deep', '[]', 'qa', 'quote', 'section', 'pending', new Date().toISOString()),
  ).toThrow(/FOREIGN KEY/);
});
it('applies the additive session migration to an old library without changing its cards or reviews', () => {
  const path = join(dir, 'before-upgrade.sqlite');
  const oldMigrations = join(dir, 'old-migrations');
  mkdirSync(join(oldMigrations, 'meta'), { recursive: true });
  const journal = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')) as { entries: { tag: string }[] };
  const cut = journal.entries.findIndex((entry) => entry.tag === '0007_review_sessions');
  expect(cut).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, cut);
  for (const { tag } of journal.entries) copyFileSync(`drizzle/${tag}.sql`, join(oldMigrations, `${tag}.sql`));
  writeFileSync(join(oldMigrations, 'meta/_journal.json'), JSON.stringify(journal));

  const sqlite = new Database(path);
  const old = drizzle(sqlite, { schema });
  migrate(old, { migrationsFolder: oldMigrations });
  sqlite.exec(`
    INSERT INTO decks (id, name, name_key, created_at) VALUES ('d1', 'D', 'd', '2026-12-01T00:00:00.000Z');
    INSERT INTO sources (id, deck_id, kind, title, status, created_at) VALUES ('s1', 'd1', 'text', 'S', 'ready', '2026-12-01T00:00:00.000Z');
    INSERT INTO lessons (source_id, summary) VALUES ('s1', '["a","b","c"]');
    INSERT INTO lesson_sections (id, source_id, idx, title) VALUES ('ls1', 's1', 1, 'L');
    INSERT INTO cards (id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind, quote, quote_before, quote_after, quote_verified, where_kind, where_n, where_title, status, created_at, adopted_at)
      VALUES ('c1', 's1', 'ls1', 1, 'Q', 'A', '[]', '', '[]', 1, 'qa', 'Q', '', '', 1, 'section', 1, 'L', 'adopted', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
    INSERT INTO reviews (id, card_id, rating, reviewed_at) VALUES ('r1', 'c1', 3, '2026-12-02T00:00:00.000Z');
  `);
  const before = {
    cards: sqlite.prepare('SELECT * FROM cards ORDER BY id').all(),
    reviews: sqlite.prepare('SELECT * FROM reviews ORDER BY id').all(),
  };
  expect(before.cards.length).toBeGreaterThan(0);
  expect(before.reviews.length).toBeGreaterThan(0);
  expect(sqlite.prepare("SELECT name FROM sqlite_schema WHERE name = 'review_sessions'").get()).toBeUndefined();
  sqlite.close();

  const upgraded = openDatabase(path);
  try {
    const cards = upgraded.$client.prepare('SELECT * FROM cards ORDER BY id').all() as Record<string, unknown>[];
    expect(cards.every((row) => row.marked_at === null)).toBe(true);
    expect(cards.map((row) => { const rest = { ...row }; delete rest.marked_at; return rest; })).toEqual(before.cards);
    expect(upgraded.$client.prepare('SELECT * FROM reviews ORDER BY id').all()).toEqual(before.reviews);
    const sessions = upgraded.$client.prepare('PRAGMA table_xinfo(review_sessions)').all() as { name: string }[];
    expect(sessions.map((column) => column.name)).toContain('last_step');
    expect(upgraded.$client.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(upgraded.$client.pragma('foreign_key_check')).toEqual([]);
  } finally {
    closeDatabase(upgraded);
  }
});
