// @vitest-environment node
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reviewBrowserDigest } from '../srs/review-browser';
import { openReviewSession, rateReviewStep } from '../srs/review-resume';
import { closeDatabase, openDatabase, type Db } from './client';
import {
  ExportSnapshotError,
  MAX_DB_SNAPSHOT_BYTES,
  MAX_EXPORT_ARTIFACT_BYTES,
  readCsv,
  readExportData,
  type BackupExportData,
  type CsvExportData,
} from './export-snapshot';

const fsControl = vi.hoisted(() => ({ failPrefix: null as string | null, rmAttempts: [] as string[] }));
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    rmSync: (...args: Parameters<typeof actual.rmSync>) => {
      const target = String(args[0]);
      fsControl.rmAttempts.push(target);
      if (fsControl.failPrefix !== null && target.startsWith(fsControl.failPrefix)) {
        throw new Error('injected rm failure');
      }
      return actual.rmSync(...args);
    },
  };
});
import { CARD_FIELDS, SOURCE_FIELDS, REVIEW_FIELDS, encodeJsonV1 } from '../export/format';

const WAL_MARKER = 'wal-only-marker-7c1f9a';
const ACCESS_URL = 'https://docs.example.test/private.pdf?access=allow-literal-42&expires=999';
const LITERAL_CARD_Q = '卡片题目：字面敏感样式文本 AKIA-0000-EXAMPLE / bearer-123 / 原文不改写';
const LITERAL_CARD_ONE = '速记答案：含"引号",逗号\n第二行 #保持';

let root = '';
let tmpBase = '';
let writer: Db | null = null;
let savedDb: string | undefined;
let savedTmp: string | undefined;

function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function tempEntries(): string[] {
  return existsSync(tmpBase) ? readdirSync(tmpBase) : [];
}

function createFixtureDb(path: string): Db {
  const db = openDatabase(path);
  const sqlite = db.$client;
  sqlite.pragma('wal_autocheckpoint = 0');
  const sql = sqlite.prepare.bind(sqlite);
  sql(
    'INSERT INTO decks (id, name, name_key, created_at) VALUES (?, ?, ?, ?)',
  ).run('deck-1', '主题', 'topic', '2026-12-17T00:00:00.000Z');
  sql(
    'INSERT INTO sources (id, deck_id, kind, title, url, file_name, material, status, fail_reason, progress, page, pages, options, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
  ).run(
    'src-1', 'deck-1', 'web', `来源 ${WAL_MARKER}`, ACCESS_URL, null, 'qa', 'review', null, 50, null, null,
    '{"deck":"auto","kind":"auto","size":"standard"}', '2026-12-17T00:00:00.000Z',
  );
  sql('INSERT INTO source_texts (source_id, text, chars) VALUES (?, ?, ?)').run('src-1', '原文内容', 4);
  sql('INSERT INTO source_sections (id, source_id, idx, title, start, end, page_start, page_end) VALUES (?,?,?,?,?,?,?,?)')
    .run('sec-1', 'src-1', 0, '第一节', 0, 4, null, null);
  sql('INSERT INTO lessons (source_id, summary) VALUES (?, ?)').run('src-1', '["要点一","要点二","要点三"]');
  sql('INSERT INTO lesson_sections (id, source_id, idx, title) VALUES (?,?,?,?)').run('ls-1', 'src-1', 0, '小节');
  sql('INSERT INTO runs (id, source_id, started_at, finished_at, status, log, seconds, cost_usd, usage) VALUES (?,?,?,?,?,?,?,?,?)')
    .run('run-1', 'src-1', '2026-12-17T00:00:00.000Z', null, 'done', '[{"step":"read"}]', 1.5, 0.25, '{"tokens":12}');
  sql('INSERT INTO settings (id, theme, font_scale, daily_new_limit, max_interval_days, model_id, updated_at) VALUES (?,?,?,?,?,?,?)')
    .run(1, 'system', 1.25, 20, 365, null, '2026-12-17T00:00:00.000Z');

  const insertCard = sql(
    `INSERT INTO cards (id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind,
      quote, quote_before, quote_after, quote_verified, where_kind, where_n, where_title, where_page, status,
      created_at, edited_at, followup_key, paused_at, deleted_at, adopted_at, due, stability, difficulty_fsrs,
      elapsed_days, scheduled_days, learning_steps, reps, lapses, state, last_review)
     VALUES (@id, @source_id, @lesson_section_id, @idx, @q, @one, @pts, @deep, @followups, @difficulty, @kind,
      @quote, @quote_before, @quote_after, @quote_verified, @where_kind, @where_n, @where_title, @where_page, @status,
      @created_at, @edited_at, @followup_key, @paused_at, @deleted_at, @adopted_at, @due, @stability, @difficulty_fsrs,
      @elapsed_days, @scheduled_days, @learning_steps, @reps, @lapses, @state, @last_review)`,
  );
  const baseCard = {
    source_id: 'src-1', lesson_section_id: null, pts: '[]', deep: '', followups: '[]', difficulty: 1, kind: 'qa',
    quote: '', quote_before: '', quote_after: '', quote_verified: 0, where_kind: 'section', where_n: null,
    where_title: null, where_page: null, status: 'adopted', created_at: '2026-12-17T00:00:00.000Z',
    edited_at: null, followup_key: null, paused_at: null, deleted_at: null, adopted_at: '2026-12-17T00:00:00.000Z',
    due: null, stability: null, difficulty_fsrs: null, elapsed_days: null, scheduled_days: null,
    learning_steps: null, reps: null, lapses: null, state: null, last_review: null,
  };
  insertCard.run({ ...baseCard, id: 'card-a', idx: 1, q: '题 A', one: '答 A' });
  insertCard.run({ ...baseCard, id: 'card-b', idx: 2, q: '题 B 暂停', one: '答 B', paused_at: '2026-12-16T00:00:00.000Z' });
  insertCard.run({ ...baseCard, id: 'card-c', idx: 3, q: '题 C 删除', one: '答 C', deleted_at: '2026-12-16T00:00:00.000Z' });
  insertCard.run({ ...baseCard, id: 'card-d', idx: 4, q: '题 D 待审', one: '答 D', status: 'pending' });
  insertCard.run({ ...baseCard, id: 'card-e', idx: 5, q: '题 E 丢弃', one: '答 E', status: 'discarded' });
  insertCard.run({ ...baseCard, id: 'card-f', idx: 6, q: LITERAL_CARD_Q, one: LITERAL_CARD_ONE, stability: 2.5, state: 2, reps: 3 });
  insertCard.run({ ...baseCard, id: 'card-wal', idx: 7, q: WAL_MARKER, one: 'WAL 答案', lesson_section_id: 'ls-1' });

  sql(
    'INSERT INTO reviews (id, card_id, rating, reviewed_at, state, due, stability, difficulty, elapsed_days, last_elapsed_days, scheduled_days, review) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
  ).run('rev-1', 'card-a', 3, '2026-12-17T00:00:00.000Z', null, null, null, null, null, null, null, null);
  sql(
    'INSERT INTO reviews (id, card_id, rating, reviewed_at, state, due, stability, difficulty, elapsed_days, last_elapsed_days, scheduled_days, review) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
  ).run('rev-wal', 'card-wal', 4, '2026-12-17T00:00:00.000Z', 2, '2026-12-20T00:00:00.000Z', 5.5, 4.25, 1, 2, 3, '{"rating":4}');
  return db;
}

function createSizedDb(path: string, targetPages: number, withCard: boolean): void {
  const migrated = openDatabase(path);
  closeDatabase(migrated);
  const db = new Database(path);
  try {
    db.pragma('journal_mode = DELETE');
    const pageSize = db.pragma('page_size', { simple: true }) as number;
    expect(pageSize).toBe(4096);
    db.exec("INSERT INTO sources (id, deck_id, kind, title, status, progress, created_at) VALUES ('src-big', NULL, 'text', 'big', 'ready', 0, '2026-12-17T00:00:00.000Z')");
    db.exec("INSERT INTO source_texts (source_id, text, chars) VALUES ('src-big', zeroblob(0), 0)");
    if (withCard) {
      db.prepare(
        `INSERT INTO cards (id, source_id, idx, q, one, pts, deep, followups, difficulty, kind, quote, quote_before, quote_after, quote_verified, where_kind, status, created_at)
         VALUES ('card-big', 'src-big', 1, '少量题', '少量答', '[]', '', '[]', 1, 'qa', '', '', '', 0, 'section', 'adopted', '2026-12-17T00:00:00.000Z')`,
      ).run();
    }
    const pageCount = () => db.pragma('page_count', { simple: true }) as number;
    const start = pageCount();
    let length = Math.max(0, (targetPages - start) * (pageSize - 4));
    let count = start;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      db.prepare('UPDATE source_texts SET text = zeroblob(?), chars = ?').run(length, length);
      count = pageCount();
      if (count === targetPages) break;
      length += (targetPages - count) * (pageSize - 4);
    }
    expect(count).toBe(targetPages);
  } finally {
    db.close();
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'shixi-export-test-'));
  tmpBase = join(root, 'tmp');
  mkdirSync(tmpBase, { mode: 0o700 });
  savedDb = process.env.SHIXI_DB;
  savedTmp = process.env.TMPDIR;
  process.env.TMPDIR = tmpBase;
  process.env.SHIXI_DB = join(root, 'shixi.db');
});

afterEach(() => {
  if (writer) {
    try {
      closeDatabase(writer);
    } catch {
      // ignore writer close failure
    }
    writer = null;
  }
  if (savedDb === undefined) delete process.env.SHIXI_DB;
  else process.env.SHIXI_DB = savedDb;
  if (savedTmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = savedTmp;
  fsControl.failPrefix = null;
  fsControl.rmAttempts = [];
  rmSync(root, { recursive: true, force: true });
});

const signal = () => new AbortController().signal;

describe('P1-07 adapter IF-03: WAL snapshot, standalone verification and roundtrip (B-06/B-10)', () => {
  it('includes committed WAL rows without modifying the live database, verifies the snapshot, and roundtrips SQLite + JSON projections', async () => {
    const dbPath = process.env.SHIXI_DB as string;
    writer = createFixtureDb(dbPath);
    const mainBefore = sha256File(dbPath);
    const walPath = `${dbPath}-wal`;
    const walBefore = sha256File(walPath);
    expect(readFileSync(dbPath).includes(Buffer.from(WAL_MARKER))).toBe(false);
    expect(readFileSync(walPath).includes(Buffer.from(WAL_MARKER))).toBe(true);

    const data = await readExportData('backup', signal()) as BackupExportData;
    expect(data.kind).toBe('backup');
    expect(data.snapshot.byteLength).toBeLessThanOrEqual(MAX_DB_SNAPSHOT_BYTES);
    expect(sha256File(dbPath)).toBe(mainBefore);
    expect(sha256File(walPath)).toBe(walBefore);
    expect(tempEntries()).toEqual([]);

    const sourceRows = data.sources;
    expect(sourceRows.map((row) => row.id)).toEqual(['src-1']);
    expect(sourceRows[0]).toMatchObject({ url: ACCESS_URL, options: '{"deck":"auto","kind":"auto","size":"standard"}', fail_reason: null });
    const cardRows = data.cards;
    expect(cardRows.map((row) => row.id)).toEqual(['card-a', 'card-b', 'card-c', 'card-d', 'card-e', 'card-f', 'card-wal']);
    expect(cardRows.find((row) => row.id === 'card-wal')).toMatchObject({ q: WAL_MARKER, one: 'WAL 答案', lesson_section_id: 'ls-1' });
    expect(cardRows.find((row) => row.id === 'card-f')).toMatchObject({ q: LITERAL_CARD_Q, one: LITERAL_CARD_ONE, stability: 2.5, state: 2 });
    expect(cardRows.find((row) => row.id === 'card-c')?.deleted_at).toBe('2026-12-16T00:00:00.000Z');
    expect(cardRows.find((row) => row.id === 'card-b')?.paused_at).toBe('2026-12-16T00:00:00.000Z');
    expect(cardRows.find((row) => row.id === 'card-d')?.status).toBe('pending');
    expect(data.reviews.map((row) => row.id)).toEqual(['rev-1', 'rev-wal']);
    expect(data.reviews[0]).toMatchObject({ review: null, difficulty: null });

    // Snapshot is a standalone SQLite file in an isolated directory, verified read-only.
    const standalone = join(root, 'standalone');
    mkdirSync(standalone, { mode: 0o700 });
    const snapshotPath = join(standalone, 'shixi.sqlite');
    writeFileSync(snapshotPath, data.snapshot);
    const snapshotDb = new Database(snapshotPath, { readonly: true, fileMustExist: true });
    try {
      expect(snapshotDb.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
      expect(snapshotDb.pragma('foreign_key_check')).toEqual([]);
      expect((snapshotDb.prepare('SELECT count(*) AS c FROM cards WHERE id = ?').get('card-wal') as { c: number }).c).toBe(1);
    } finally {
      snapshotDb.close();
    }
    expect(readdirSync(standalone)).toEqual(['shixi.sqlite']);

    // Restore with SQLite backup into a brand new empty isolated database and compare every table.
    const restoredPath = join(root, 'restored', 'restored.sqlite');
    mkdirSync(join(root, 'restored'), { mode: 0o700 });
    const snapSource = new Database(snapshotPath, { readonly: true, fileMustExist: true });
    try {
      await snapSource.backup(restoredPath);
    } finally {
      snapSource.close();
    }
    const snapRead = new Database(snapshotPath, { readonly: true, fileMustExist: true });
    const restoredRead = new Database(restoredPath, { readonly: true, fileMustExist: true });
    try {
      const tables = [
        'decks', 'sources', 'source_texts', 'source_sections', 'runs', 'lessons', 'lesson_sections',
        'cards', 'settings', 'reviews', '__drizzle_migrations',
      ];
      for (const table of tables) {
        const original = snapRead.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all();
        const restored = restoredRead.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all();
        expect(restored, table).toEqual(original);
      }
      expect((restoredRead.prepare('SELECT count(*) AS c FROM sources').get() as { c: number }).c).toBe(1);
      expect((restoredRead.prepare('SELECT count(*) AS c FROM cards').get() as { c: number }).c).toBe(7);
      expect((restoredRead.prepare('SELECT count(*) AS c FROM reviews').get() as { c: number }).c).toBe(2);
    } finally {
      snapRead.close();
      restoredRead.close();
    }

    // Load JSON v1 into test-only projection tables and compare rows, relationships and nulls.
    const json = JSON.parse(encodeJsonV1(data).toString('utf8')) as {
      sources: Record<string, unknown>[];
      cards: Record<string, unknown>[];
      reviews: Record<string, unknown>[];
    };
    const projection = new Database(':memory:');
    try {
      projection.exec(`
        CREATE TABLE json_sources (id TEXT PRIMARY KEY, deck_id TEXT, kind TEXT, title TEXT, url TEXT, file_name TEXT, material TEXT, status TEXT, fail_reason TEXT, progress INTEGER, page INTEGER, pages INTEGER, options TEXT, created_at TEXT);
        CREATE TABLE json_cards (id TEXT PRIMARY KEY, source_id TEXT, lesson_section_id TEXT, idx INTEGER, q TEXT, one TEXT, pts TEXT, deep TEXT, followups TEXT, difficulty INTEGER, kind TEXT, quote TEXT, quote_before TEXT, quote_after TEXT, quote_verified INTEGER, where_kind TEXT, where_n INTEGER, where_title TEXT, where_page INTEGER, status TEXT, created_at TEXT, edited_at TEXT, followup_key TEXT, paused_at TEXT, deleted_at TEXT, adopted_at TEXT, due TEXT, stability REAL, difficulty_fsrs REAL, elapsed_days INTEGER, scheduled_days INTEGER, learning_steps INTEGER, reps INTEGER, lapses INTEGER, state INTEGER, last_review TEXT, FOREIGN KEY (source_id) REFERENCES json_sources(id));
        CREATE TABLE json_reviews (id TEXT PRIMARY KEY, card_id TEXT REFERENCES json_cards(id), rating INTEGER, reviewed_at TEXT, state INTEGER, due TEXT, stability REAL, difficulty REAL, elapsed_days INTEGER, last_elapsed_days INTEGER, scheduled_days INTEGER, review TEXT);
      `);
      const insert = (table: string, fields: readonly string[], row: Record<string, unknown>) => {
        projection.prepare(
          `INSERT INTO ${table} (${fields.map((f) => `"${f}"`).join(',')}) VALUES (${fields.map(() => '?').join(',')})`,
        ).run(...fields.map((field) => row[field]));
      };
      for (const row of json.sources) insert('json_sources', SOURCE_FIELDS, row);
      for (const row of json.cards) insert('json_cards', CARD_FIELDS, row);
      for (const row of json.reviews) insert('json_reviews', REVIEW_FIELDS, row);
      expect(projection.prepare('SELECT count(*) AS c FROM json_cards WHERE source_id NOT IN (SELECT id FROM json_sources)').get()).toEqual({ c: 0 });
      expect(projection.prepare('SELECT count(*) AS c FROM json_reviews WHERE card_id NOT IN (SELECT id FROM json_cards)').get()).toEqual({ c: 0 });
      expect(projection.prepare("SELECT count(*) AS c FROM json_cards WHERE status = 'pending'").get()).toEqual({ c: 1 });
      expect(projection.prepare('SELECT count(*) AS c FROM json_cards WHERE paused_at IS NOT NULL').get()).toEqual({ c: 1 });
      expect(projection.prepare('SELECT count(*) AS c FROM json_cards WHERE deleted_at IS NOT NULL').get()).toEqual({ c: 1 });
      expect(projection.prepare('SELECT review FROM json_reviews WHERE id = ?').get('rev-1')).toEqual({ review: null });
      const snapRead2 = new Database(snapshotPath, { readonly: true, fileMustExist: true });
      try {
        const expectedCards = snapRead2.prepare(`SELECT ${CARD_FIELDS.map((f) => `"${f}"`).join(',')} FROM cards ORDER BY id COLLATE BINARY`).all();
        const projectedCards = projection.prepare(`SELECT ${CARD_FIELDS.map((f) => `"${f}"`).join(',')} FROM json_cards ORDER BY id COLLATE BINARY`).all();
        expect(projectedCards).toEqual(expectedCards);
        const expectedSources = snapRead2.prepare(`SELECT ${SOURCE_FIELDS.map((f) => `"${f}"`).join(',')} FROM sources ORDER BY id COLLATE BINARY`).all();
        const projectedSources = projection.prepare(`SELECT ${SOURCE_FIELDS.map((f) => `"${f}"`).join(',')} FROM json_sources ORDER BY id COLLATE BINARY`).all();
        expect(projectedSources).toEqual(expectedSources);
        const expectedReviews = snapRead2.prepare(`SELECT ${REVIEW_FIELDS.map((f) => `"${f}"`).join(',')} FROM reviews ORDER BY id COLLATE BINARY`).all();
        const projectedReviews = projection.prepare(`SELECT ${REVIEW_FIELDS.map((f) => `"${f}"`).join(',')} FROM json_reviews ORDER BY id COLLATE BINARY`).all();
        expect(projectedReviews).toEqual(expectedReviews);
      } finally {
        snapRead2.close();
      }
    } finally {
      projection.close();
    }
  });

  it('keeps an interleaved second WAL transaction wholly present or absent across snapshot and JSON', async () => {
    const dbPath = process.env.SHIXI_DB as string;
    writer = createFixtureDb(dbPath);
    const sqlite = writer.$client;
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      sqlite.prepare(
        `INSERT INTO sources (id, deck_id, kind, title, url, file_name, material, status, fail_reason, progress, page, pages, options, created_at)
         VALUES ('src-later', NULL, 'web', 'later group', 'https://example.test/later', NULL, 'qa', 'ready', NULL, 100, NULL, NULL, NULL, '2026-12-17T00:00:00.000Z')`,
      ).run();
      sqlite.prepare(
        `INSERT INTO cards (id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind, quote,
          quote_before, quote_after, quote_verified, where_kind, status, created_at)
         VALUES ('card-later', 'src-later', NULL, 1, 'later question', 'later answer', '[]', '', '[]', 1, 'qa', '', '', '', 0, 'section', 'adopted', '2026-12-17T00:00:00.000Z')`,
      ).run();
      sqlite.prepare('INSERT INTO reviews (id, card_id, rating, reviewed_at) VALUES (?, ?, 3, ?)')
        .run('rev-later', 'card-later', '2026-12-17T00:00:00.000Z');
      const before = await readExportData('backup', signal()) as BackupExportData;
      expect(before.sources.map((row) => row.id)).not.toContain('src-later');
      expect(before.cards.map((row) => row.id)).not.toContain('card-later');
      expect(before.reviews.map((row) => row.id)).not.toContain('rev-later');
      const beforeSnapshot = join(root, 'before-later.sqlite');
      writeFileSync(beforeSnapshot, before.snapshot);
      const beforeDb = new Database(beforeSnapshot, { readonly: true, fileMustExist: true });
      try {
        expect((beforeDb.prepare("SELECT count(*) AS c FROM cards WHERE id = 'card-later'").get() as { c: number }).c).toBe(0);
      } finally {
        beforeDb.close();
      }
      sqlite.exec('COMMIT');
    } finally {
      if (sqlite.inTransaction) sqlite.exec('ROLLBACK');
    }
    const after = await readExportData('backup', signal()) as BackupExportData;
    expect(after.sources.map((row) => row.id)).toContain('src-later');
    expect(after.cards.map((row) => row.id)).toContain('card-later');
    expect(after.reviews.map((row) => row.id)).toContain('rev-later');
    const afterSnapshot = join(root, 'after-later.sqlite');
    writeFileSync(afterSnapshot, after.snapshot);
    const afterDb = new Database(afterSnapshot, { readonly: true, fileMustExist: true });
    try {
      expect((afterDb.prepare("SELECT count(*) AS c FROM cards WHERE id = 'card-later'").get() as { c: number }).c).toBe(1);
      expect((afterDb.prepare("SELECT count(*) AS c FROM sources WHERE id = 'src-later'").get() as { c: number }).c).toBe(1);
      expect((afterDb.prepare("SELECT count(*) AS c FROM reviews WHERE id = 'rev-later'").get() as { c: number }).c).toBe(1);
    } finally {
      afterDb.close();
    }
    expect(tempEntries()).toEqual([]);
  });

  it('rejects schema drift introduced between the page-count preflight and snapshot validation', async () => {
    const dbPath = join(root, 'shixi.db');
    writer = createFixtureDb(dbPath);
    const originalBackup = (Database.prototype as unknown as { backup: (...args: unknown[]) => Promise<unknown> }).backup;
    const proto = Database.prototype as unknown as { backup: (...args: unknown[]) => Promise<unknown> };
    proto.backup = async function mutatedBackup(this: Database.Database, ...args: unknown[]) {
      const other = new Database(dbPath);
      try {
        other.exec('ALTER TABLE cards ADD COLUMN sneaky_credential text');
      } finally {
        other.close();
      }
      return originalBackup.apply(this, args);
    };
    try {
      await expect(readExportData('backup', signal())).rejects.toMatchObject({ name: 'ExportSnapshotError', reason: 'schema' });
      expect(tempEntries()).toEqual([]);
    } finally {
      proto.backup = originalBackup;
    }
  });

  it('creates the temporary workspace with mode 0700 and removes only its own files', async () => {
    process.env.SHIXI_DB = join(root, 'shixi.db');
    writer = createFixtureDb(process.env.SHIXI_DB);
    const originalBackup = (Database.prototype as unknown as { backup: (...args: unknown[]) => Promise<unknown> }).backup;
    let observedMode: number | null = null;
    let observedEntries: string[] = [];
    const proto = Database.prototype as unknown as { backup: (...args: unknown[]) => Promise<unknown> };
    proto.backup = async function delayedBackup(this: Database.Database, ...args: unknown[]) {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return originalBackup.apply(this, args);
    };
    try {
      const pending = readExportData('backup', signal());
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline) {
        const entries = tempEntries();
        if (entries.length > 0) {
          observedEntries = entries;
          observedMode = statSync(join(tmpBase, entries[0])).mode & 0o777;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      const data = await pending;
      expect(data.kind).toBe('backup');
      expect(observedEntries).toHaveLength(1);
      expect(observedEntries[0]).toMatch(/^shixi-export-/);
      expect(observedMode).toBe(0o700);
      expect(tempEntries()).toEqual([]);
    } finally {
      proto.backup = originalBackup;
    }
  });
});

describe('P1-07 adapter IF-03: schema fingerprint fails closed (B-10/ARCHITECTURE §4)', () => {
  function rejectWithFreshDb(name: string, mutate: (db: Database.Database) => void) {
    const path = join(root, `${name}.db`);
    const migrated = openDatabase(path);
    closeDatabase(migrated);
    const raw = new Database(path);
    try {
      mutate(raw);
    } finally {
      raw.close();
    }
    process.env.SHIXI_DB = path;
  }

  it('preserves accepted search indexes and browser-attempt metadata across a standalone backup', async () => {
    process.env.SHIXI_DB = join(root, 'integrated.db');
    writer = createFixtureDb(process.env.SHIXI_DB);
    writer.$client.prepare("UPDATE runs SET kind = 'browser', browser_attempted_at = ? WHERE id = 'run-1'")
      .run('2026-12-18T00:00:00.000Z');
    writer.$client.prepare("UPDATE cards SET lesson_section_id = 'ls-1' WHERE id = 'card-a'").run();
    const data = await readExportData('backup', signal()) as BackupExportData;
    const restoredPath = join(root, 'integrated-restored.sqlite');
    writeFileSync(restoredPath, data.snapshot);
    const restored = new Database(restoredPath, { readonly: true, fileMustExist: true });
    try {
      expect(restored.prepare("SELECT kind, browser_attempted_at FROM runs WHERE id = 'run-1'").get())
        .toEqual({ kind: 'browser', browser_attempted_at: '2026-12-18T00:00:00.000Z' });
      expect(restored.prepare('SELECT card_id FROM card_search_fts WHERE card_search_fts MATCH ?').all('"题 A"'))
        .toEqual([{ card_id: 'card-a' }]);
      expect(restored.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(restored.pragma('foreign_key_check')).toEqual([]);
    } finally {
      restored.close();
    }
    expect(tempEntries()).toEqual([]);
  });

  it('preserves the additive round in the SQLite copy without exporting the browser token or new JSON fields', async () => {
    process.env.SHIXI_DB = join(root, 'with-review-session.db');
    writer = createFixtureDb(process.env.SHIXI_DB);
    const now = new Date(2026, 11, 19, 14, 20);
    const browserToken = 'c9cb5466-8489-43b0-a88d-dcffce9fddcf';
    const browserDigest = reviewBrowserDigest(browserToken)!;
    const initial = openReviewSession(browserDigest, now, writer);
    if (initial.phase !== 'active') throw new Error('missing fixture queue');
    const expected = rateReviewStep(browserDigest, initial.step, 3, now, writer);
    expect(expected).toMatchObject({ phase: 'active', index: 2, total: 2 });

    const data = await readExportData('backup', signal()) as BackupExportData;
    expect(Object.keys(data).sort()).toEqual(['cards', 'kind', 'reviews', 'snapshot', 'sources']);
    expect(Buffer.from(data.snapshot).includes(browserToken)).toBe(false);
    const restoredPath = join(root, 'review-session-restored.sqlite');
    writeFileSync(restoredPath, data.snapshot);
    const restored = openDatabase(restoredPath);
    try {
      expect(openReviewSession(browserDigest, now, restored)).toEqual(expected);
      expect(restored.$client.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(restored.$client.pragma('foreign_key_check')).toEqual([]);
    } finally {
      closeDatabase(restored);
    }
  });

  it('fails closed when an unapproved column is added to the review session table', async () => {
    rejectWithFreshDb('altered-session', (raw) => raw.exec('ALTER TABLE review_sessions ADD COLUMN raw_token text'));
    await expect(readExportData('backup', signal())).rejects.toMatchObject({ reason: 'schema' });
    await expect(readExportData('csv', signal())).rejects.toMatchObject({ reason: 'schema' });
  });

  it('still rejects a replaced known search trigger SQL before any backup', async () => {
    process.env.SHIXI_DB = join(root, 'altered-search.db');
    writer = createFixtureDb(process.env.SHIXI_DB);
    writer.$client.exec('DROP TRIGGER card_search_cards_update');
    writer.$client.exec('CREATE TRIGGER card_search_cards_update AFTER UPDATE ON cards BEGIN SELECT 1; END');
    await expect(readExportData('backup', signal())).rejects.toMatchObject({ reason: 'schema' });
    expect(tempEntries()).toEqual([]);
  });

  it('rejects an unauthorized new column even when every value is NULL', async () => {
    rejectWithFreshDb('new-column', (raw) => {
      raw.exec('ALTER TABLE cards ADD COLUMN secret_credential text');
    });
    await expect(readExportData('backup', signal())).rejects.toMatchObject({ name: 'ExportSnapshotError', reason: 'schema' });
    expect(tempEntries()).toEqual([]);
  });

  it('rejects new tables, triggers, views, virtual tables and hidden generated columns', async () => {
    const cases: [string, (db: Database.Database) => void][] = [
      ['extra-table', (db) => db.exec('CREATE TABLE extra_credentials (id TEXT PRIMARY KEY, value TEXT)')],
      ['trigger', (db) => db.exec('CREATE TRIGGER cards_audit AFTER INSERT ON cards BEGIN SELECT 1; END')],
      ['view', (db) => db.exec('CREATE VIEW card_view AS SELECT id FROM cards')],
      ['virtual', (db) => db.exec('CREATE VIRTUAL TABLE docs_fts USING fts5(content)')],
      ['generated', (db) => db.exec("ALTER TABLE cards ADD COLUMN generated_col TEXT GENERATED ALWAYS AS (q || '') VIRTUAL")],
    ];
    for (const [name, mutate] of cases) {
      rejectWithFreshDb(name, mutate);
      await expect(readExportData('backup', signal()), name).rejects.toMatchObject({ name: 'ExportSnapshotError' });
      expect(tempEntries(), name).toEqual([]);
    }
  });

  it('rejects migration drift and missing migrations', async () => {
    const cases: [string, (db: Database.Database) => void][] = [
      ['hash-drift', (db) => db.exec("UPDATE __drizzle_migrations SET hash = 'deadbeef' WHERE rowid = 1")],
      ['extra-migration', (db) => db.exec("INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('x', 1)")],
      ['missing-migration', (db) => db.exec('DELETE FROM __drizzle_migrations WHERE rowid = (SELECT max(rowid) FROM __drizzle_migrations)')],
      ['created-at-drift', (db) => db.exec('UPDATE __drizzle_migrations SET created_at = created_at + 1 WHERE rowid = 1')],
    ];
    for (const [name, mutate] of cases) {
      rejectWithFreshDb(name, mutate);
      await expect(readExportData('backup', signal()), name).rejects.toMatchObject({ name: 'ExportSnapshotError', reason: 'schema' });
      await expect(readExportData('csv', signal()), `${name}-csv`).rejects.toMatchObject({ name: 'ExportSnapshotError', reason: 'schema' });
      expect(tempEntries(), name).toEqual([]);
    }
  });

  it('rejects a bad database file, an empty unsupported database, a missing file and CSV against an extra column', async () => {
    const badPath = join(root, 'bad.db');
    writeFileSync(badPath, Buffer.from('this is not a sqlite database'));
    process.env.SHIXI_DB = badPath;
    await expect(readExportData('backup', signal())).rejects.toBeInstanceOf(ExportSnapshotError);
    await expect(readExportData('csv', signal())).rejects.toBeInstanceOf(ExportSnapshotError);
    expect(tempEntries()).toEqual([]);

    const emptyPath = join(root, 'empty.db');
    const empty = new Database(emptyPath);
    empty.close();
    process.env.SHIXI_DB = emptyPath;
    await expect(readExportData('backup', signal())).rejects.toBeInstanceOf(ExportSnapshotError);
    await expect(readExportData('csv', signal())).rejects.toBeInstanceOf(ExportSnapshotError);

    process.env.SHIXI_DB = join(root, 'missing.db');
    await expect(readExportData('backup', signal())).rejects.toBeInstanceOf(ExportSnapshotError);
    await expect(readExportData('csv', signal())).rejects.toBeInstanceOf(ExportSnapshotError);
    expect(tempEntries()).toEqual([]);

    rejectWithFreshDb('csv-column', (raw) => {
      raw.exec('ALTER TABLE cards ADD COLUMN extra text');
    });
    await expect(readExportData('csv', signal())).rejects.toMatchObject({ reason: 'schema' });
    expect(tempEntries()).toEqual([]);
  });
});

describe('P1-07 adapter IF-03: CSV bounded projection and backup size preflight (OD2/OD3/B-11)', () => {
  it('projects adopted non-deleted cards including paused, ordered by BINARY id, without backup side effects', async () => {
    process.env.SHIXI_DB = join(root, 'shixi.db');
    writer = createFixtureDb(process.env.SHIXI_DB);
    const mainBefore = sha256File(process.env.SHIXI_DB);
    const walBefore = sha256File(`${process.env.SHIXI_DB}-wal`);
    const data = await readExportData('csv', signal()) as CsvExportData;
    expect(data.kind).toBe('csv');
    const rows = data.segments.flat();
    expect(rows.map((row) => row.q)).toEqual(['题 A', '题 B 暂停', LITERAL_CARD_Q, WAL_MARKER]);
    expect(rows[2].one).toBe(LITERAL_CARD_ONE);
    expect(sha256File(process.env.SHIXI_DB)).toBe(mainBefore);
    expect(sha256File(`${process.env.SHIXI_DB}-wal`)).toBe(walBefore);
    expect(tempEntries()).toEqual([]);
  });

  it('returns no eligible rows for an empty database and rejects blank front/back cards', async () => {
    const emptyDb = openDatabase(process.env.SHIXI_DB as string);
    closeDatabase(emptyDb);
    const emptyData = await readExportData('csv', signal()) as CsvExportData;
    expect(emptyData.segments).toEqual([]);
    expect(tempEntries()).toEqual([]);

    const db = openDatabase(process.env.SHIXI_DB as string);
    try {
      db.$client.prepare(
        `INSERT INTO sources (id, kind, title, status, progress, created_at) VALUES ('s-blank', 'text', 't', 'ready', 0, 't')`,
      ).run();
      db.$client.prepare(
        `INSERT INTO cards (id, source_id, idx, q, one, pts, deep, followups, difficulty, kind, quote, quote_verified, where_kind, status, created_at)
         VALUES ('c-blank', 's-blank', 1, '   ', 'ok', '[]', '', '[]', 1, 'qa', '', 0, 'section', 'adopted', 't')`,
      ).run();
    } finally {
      closeDatabase(db);
    }
    await expect(readExportData('csv', signal())).rejects.toMatchObject({ name: 'ExportSnapshotError', reason: 'invalid' });
    expect(tempEntries()).toEqual([]);
  });

  it('enforces the 64 MiB backup preflight at one page below, exactly at, and one page above, while CSV still works for a large database', async () => {
    const pagesBelow = MAX_DB_SNAPSHOT_BYTES / 4096 - 1;
    const pagesAt = MAX_DB_SNAPSHOT_BYTES / 4096;
    const pagesAbove = pagesAt + 1;

    const belowPath = join(root, 'below.db');
    createSizedDb(belowPath, pagesBelow, false);
    process.env.SHIXI_DB = belowPath;
    const below = await readExportData('backup', signal()) as BackupExportData;
    expect(below.kind).toBe('backup');
    expect(statSync(belowPath).size).toBe(MAX_DB_SNAPSHOT_BYTES - 4096);
    expect(below.snapshot.byteLength).toBeLessThanOrEqual(MAX_DB_SNAPSHOT_BYTES);
    expect(tempEntries()).toEqual([]);

    const atPath = join(root, 'at.db');
    createSizedDb(atPath, pagesAt, false);
    process.env.SHIXI_DB = atPath;
    const at = await readExportData('backup', signal()) as BackupExportData;
    expect(statSync(atPath).size).toBe(MAX_DB_SNAPSHOT_BYTES);
    expect(at.snapshot.byteLength).toBe(MAX_DB_SNAPSHOT_BYTES);
    expect(tempEntries()).toEqual([]);

    const abovePath = join(root, 'above.db');
    createSizedDb(abovePath, pagesAbove, true);
    process.env.SHIXI_DB = abovePath;
    await expect(readExportData('backup', signal())).rejects.toMatchObject({ name: 'ExportSnapshotError', reason: 'limit' });
    expect(tempEntries()).toEqual([]);
    const csv = await readExportData('csv', signal()) as CsvExportData;
    expect(csv.segments.flat()).toEqual([{ q: '少量题', one: '少量答' }]);
    expect(tempEntries()).toEqual([]);
  }, 60000);
});

describe('P1-07 adapter IF-03: pre-copy schema audit, cleanup failure and CSV materialization bounds', () => {
  it('rejects an unauthorized source schema before creating a temp workspace or calling SQLite backup', async () => {
    const dbPath = join(root, 'preflight-schema.db');
    process.env.SHIXI_DB = dbPath;
    writer = createFixtureDb(dbPath);
    writer.$client.exec('ALTER TABLE cards ADD COLUMN secret_credential text');
    const proto = Database.prototype as unknown as { backup: (...args: unknown[]) => Promise<unknown> };
    const originalBackup = proto.backup;
    let backupCalls = 0;
    proto.backup = async function guardedBackup(this: Database.Database, ...args: unknown[]) {
      backupCalls += 1;
      return originalBackup.apply(this, args);
    };
    try {
      await expect(readExportData('backup', signal())).rejects.toMatchObject({ name: 'ExportSnapshotError', reason: 'schema' });
      expect(backupCalls).toBe(0);
      expect(tempEntries()).toEqual([]);
    } finally {
      proto.backup = originalBackup;
    }
  });

  it('fails the backup when the request directory cannot be removed and leaves other directories untouched', async () => {
    const dbPath = process.env.SHIXI_DB as string;
    writer = createFixtureDb(dbPath);
    const sibling = join(tmpBase, 'keep-sibling');
    mkdirSync(sibling, { mode: 0o700 });
    fsControl.failPrefix = join(tmpBase, 'shixi-export-');
    fsControl.rmAttempts = [];
    try {
      await expect(readExportData('backup', signal())).rejects.toMatchObject({ name: 'ExportSnapshotError', reason: 'invalid' });
      expect(fsControl.rmAttempts.length).toBeGreaterThanOrEqual(2);
      expect(fsControl.rmAttempts.every((target) => target.startsWith(fsControl.failPrefix as string))).toBe(true);
      const leftover = tempEntries().filter((name) => name.startsWith('shixi-export-'));
      expect(leftover).toHaveLength(1);
      expect(existsSync(join(tmpBase, leftover[0], 'snapshot', 'shixi.sqlite'))).toBe(true);
      expect(existsSync(sibling)).toBe(true);
    } finally {
      fsControl.failPrefix = null;
      for (const name of tempEntries().filter((entry) => entry.startsWith('shixi-export-'))) {
        rmSync(join(tmpBase, name), { recursive: true, force: true });
      }
    }
  });

  it('rejects an oversized single CSV field before preparing the content projection', async () => {
    const dbPath = join(root, 'huge-field.db');
    const migrated = openDatabase(dbPath);
    closeDatabase(migrated);
    const raw = new Database(dbPath);
    try {
      raw.exec("INSERT INTO sources (id, deck_id, kind, title, status, progress, created_at) VALUES ('src-huge', NULL, 'text', 'huge', 'ready', 0, '2026-12-17T00:00:00.000Z')");
      raw.prepare(
        `INSERT INTO cards (id, source_id, idx, q, one, pts, deep, followups, difficulty, kind, quote, quote_before, quote_after, quote_verified, where_kind, status, created_at)
         VALUES ('card-huge', 'src-huge', 1, 'small', 'a', '[]', '', '[]', 1, 'qa', '', '', '', 0, 'section', 'adopted', '2026-12-17T00:00:00.000Z')`,
      ).run();
      raw.prepare('UPDATE cards SET q = CAST(zeroblob(?) AS TEXT) WHERE id = ?').run(MAX_EXPORT_ARTIFACT_BYTES + 1, 'card-huge');
    } finally {
      raw.close();
    }
    process.env.SHIXI_DB = dbPath;
    const prepared: string[] = [];
    const proto = Database.prototype as unknown as { prepare: (sql: string, ...rest: unknown[]) => unknown };
    const originalPrepare = proto.prepare;
    proto.prepare = function recordingPrepare(this: Database.Database, sql: string, ...rest: unknown[]) {
      prepared.push(sql);
      return originalPrepare.call(this, sql, ...rest);
    };
    try {
      await expect(readCsv(signal())).rejects.toMatchObject({ name: 'ExportSnapshotError', reason: 'limit' });
      expect(prepared.some((sql) => sql.startsWith('SELECT "q", "one"'))).toBe(false);
      expect(tempEntries()).toEqual([]);
    } finally {
      proto.prepare = originalPrepare;
    }
  }, 60000);

  it('bounds cumulative short-row overhead before materialization and processes accepted rows in segments', async () => {
    const dbPath = join(root, 'many-rows.db');
    const migrated = openDatabase(dbPath);
    closeDatabase(migrated);
    const count = 1000;
    const raw = new Database(dbPath);
    try {
      raw.pragma('journal_mode = DELETE');
      raw.exec("INSERT INTO sources (id, deck_id, kind, title, status, progress, created_at) VALUES ('src-many', NULL, 'text', 'many', 'ready', 0, '2026-12-17T00:00:00.000Z')");
      const insert = raw.prepare(
        `INSERT INTO cards (id, source_id, idx, q, one, pts, deep, followups, difficulty, kind, quote, quote_before, quote_after, quote_verified, where_kind, status, created_at)
         VALUES (?, 'src-many', ?, 'a', 'b', '[]', '', '[]', 1, 'qa', '', '', '', 0, 'section', 'adopted', '2026-12-17T00:00:00.000Z')`,
      );
      raw.transaction(() => {
        for (let index = 1; index <= count; index += 1) {
          insert.run(`card-${String(index).padStart(4, '0')}`, index);
        }
      })();
    } finally {
      raw.close();
    }
    process.env.SHIXI_DB = dbPath;
    const directives = Buffer.byteLength('#separator:Comma\r\n#html:false\r\n#columns:Front,Back', 'utf8');
    const exactBytes = directives + count * 9;
    const prepared: string[] = [];
    const proto = Database.prototype as unknown as { prepare: (sql: string, ...rest: unknown[]) => unknown };
    const originalPrepare = proto.prepare;
    proto.prepare = function recordingPrepare(this: Database.Database, sql: string, ...rest: unknown[]) {
      prepared.push(sql);
      return originalPrepare.call(this, sql, ...rest);
    };
    try {
      await expect(readCsv(signal(), exactBytes - 1)).rejects.toMatchObject({ name: 'ExportSnapshotError', reason: 'limit' });
      expect(prepared.some((sql) => sql.startsWith('SELECT "q", "one"'))).toBe(false);
      const data = await readCsv(signal(), exactBytes) as CsvExportData;
      expect(prepared.some((sql) => sql.startsWith('SELECT "q", "one"'))).toBe(true);
      expect(data.segments.map((segment) => segment.length)).toEqual([256, 256, 256, 232]);
      expect(data.segments.flat()).toHaveLength(count);
      expect(data.segments[0]?.[0]).toEqual({ q: 'a', one: 'b' });
      expect(tempEntries()).toEqual([]);
    } finally {
      proto.prepare = originalPrepare;
    }
  });
});
