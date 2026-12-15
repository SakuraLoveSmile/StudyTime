// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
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