// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isSearchTargetEligible, searchCards, searchSourceOptions } from './search-repo';
import { closeDatabase, openDatabase, type Db } from './client';

const DRIZZLE_DIR = join(process.cwd(), 'drizzle');

interface Journal {
  entries: { idx: number; when: number; tag: string }[];
}

function journal(): Journal {
  return JSON.parse(readFileSync(join(DRIZZLE_DIR, 'meta', '_journal.json'), 'utf8')) as Journal;
}

let dir = '';
const opened: Db[] = [];

function open(path = 'test.db'): Db {
  const db = openDatabase(join(dir, path));
  opened.push(db);
  return db;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shixi-search-repo-'));
});

afterEach(() => {
  for (const db of opened.splice(0)) {
    try {
      closeDatabase(db);
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

function addSource(
  sqlite: Database.Database,
  input: { id: string; title?: string; kind?: 'web' | 'pdf' | 'text'; createdAt?: string },
): void {
  sqlite
    .prepare('INSERT INTO sources (id, kind, title, status, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(
      input.id,
      input.kind ?? 'web',
      input.title ?? `来源 ${input.id}`,
      'ready',
      input.createdAt ?? '2026-12-01T00:00:00.000Z',
    );
}

function addSection(
  sqlite: Database.Database,
  input: { id: string; sourceId: string; idx?: number; title?: string },
): void {
  sqlite
    .prepare('INSERT INTO lesson_sections (id, source_id, idx, title) VALUES (?, ?, ?, ?)')
    .run(input.id, input.sourceId, input.idx ?? 1, input.title ?? '第一节');
}

interface CardSeed {
  id: string;
  sourceId: string;
  sectionId?: string | null;
  idx?: number;
  q?: string;
  one?: string;
  pts?: string[];
  deep?: string;
  status?: 'pending' | 'adopted' | 'discarded';
  createdAt?: string;
  deletedAt?: string | null;
  pausedAt?: string | null;
}

function addCard(sqlite: Database.Database, input: CardSeed): void {
  sqlite
    .prepare(
      `INSERT INTO cards (
        id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind,
        quote, quote_verified, where_kind, status, created_at, deleted_at, paused_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', 1, 'qa', '引用', 0, 'page', ?, ?, ?, ?)`,
    )
    .run(
      input.id,
      input.sourceId,
      input.sectionId ?? null,
      input.idx ?? 1,
      input.q ?? '',
      input.one ?? '',
      JSON.stringify(input.pts ?? []),
      input.deep ?? '',
      input.status ?? 'adopted',
      input.createdAt ?? '2026-12-01T00:00:00.000Z',
      input.deletedAt ?? null,
      input.pausedAt ?? null,
    );
}

function createPreMigrationDb(path: string, seed?: (sqlite: Database.Database) => void): void {
  const raw = new Database(path);
  raw.pragma('foreign_keys = ON');
  const legacy = journal().entries.filter((entry) => entry.idx <= 4);
  for (const entry of legacy) {
    const text = readFileSync(join(DRIZZLE_DIR, `${entry.tag}.sql`), 'utf8');
    for (const statement of text.split('--> statement-breakpoint')) {
      if (statement.trim()) raw.exec(statement);
    }
  }
  raw.exec('CREATE TABLE "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)');
  raw
    .prepare('INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)')
    .run('legacy', legacy.at(-1)!.when);
  seed?.(raw);
  raw.close();
}

function ftsRows(sqlite: Database.Database): { cardId: string; question: string; answer: string; sourceTitle: string; rowid: number }[] {
  return sqlite
    .prepare('SELECT card_id AS cardId, question, answer, source_title AS sourceTitle, rowid FROM card_search_fts ORDER BY card_id')
    .all() as { cardId: string; question: string; answer: string; sourceTitle: string; rowid: number }[];
}

function expectedEligibleIds(sqlite: Database.Database): string[] {
  const rows = sqlite
    .prepare(
      `SELECT c.id AS id
       FROM cards AS c
       JOIN sources AS s ON s.id = c.source_id
       JOIN lesson_sections AS ls ON ls.id = c.lesson_section_id AND ls.source_id = c.source_id
       WHERE c.status = 'adopted' AND c.deleted_at IS NULL
       ORDER BY c.id`,
    )
    .all() as { id: string }[];
  return rows.map((row) => row.id);
}

function assertProjection(sqlite: Database.Database): void {
  const counts = sqlite
    .prepare('SELECT card_id AS cardId, COUNT(*) AS count FROM card_search_fts GROUP BY card_id ORDER BY card_id')
    .all() as { cardId: string; count: number }[];
  expect(counts.every((row) => row.count === 1)).toBe(true);
  expect(counts.map((row) => row.cardId)).toEqual(expectedEligibleIds(sqlite));
}

function snapshot(sqlite: Database.Database, table: string): string {
  return JSON.stringify(sqlite.prepare(`SELECT * FROM ${table} ORDER BY id`).all());
}

function localMinute(iso: string): string {
  const date = new Date(iso);
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${hour}:${minute}`;
}

describe('B-08 migration and index lifecycle', () => {
  it('B-08 migrates an empty database, creates the trigram projection and reopens cleanly', () => {
    const db = open();
    const sqlite = db.$client;
    const schema = sqlite
      .prepare("SELECT type, name, sql FROM sqlite_master WHERE name IN ('card_search_fts', 'card_search_projection') ORDER BY name")
      .all() as { type: string; name: string; sql: string }[];
    expect(schema.find((row) => row.name === 'card_search_fts')).toMatchObject({ type: 'table' });
    expect(schema.find((row) => row.name === 'card_search_fts')!.sql).toContain("tokenize = 'trigram'");
    expect(schema.find((row) => row.name === 'card_search_projection')).toMatchObject({ type: 'view' });
    const triggers = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'card_search_%' ORDER BY name")
      .all() as { name: string }[];
    expect(triggers.map((row) => row.name)).toEqual([
      'card_search_cards_delete',
      'card_search_cards_insert',
      'card_search_cards_update',
      'card_search_lesson_sections_delete',
      'card_search_lesson_sections_update',
      'card_search_sources_delete',
      'card_search_sources_update',
    ]);
    const applied = sqlite.prepare('SELECT COUNT(*) AS count FROM "__drizzle_migrations"').get() as { count: number };
    expect(applied.count).toBe(journal().entries.length);

    addSource(sqlite, { id: 's1', title: 'Redis 缓存' });
    addSection(sqlite, { id: 'ls1', sourceId: 's1' });
    addCard(sqlite, { id: 'c1', sourceId: 's1', sectionId: 'ls1', q: '缓存穿透怎么防', one: '布隆过滤器' });
    const matched = sqlite
      .prepare('SELECT card_id AS cardId FROM card_search_fts WHERE card_search_fts MATCH ?')
      .all('"缓穿透"');
    expect(matched).toEqual([]);
    expect(
      sqlite.prepare('SELECT card_id AS cardId FROM card_search_fts WHERE card_search_fts MATCH ?').all('"缓存穿"'),
    ).toEqual([{ cardId: 'c1' }]);
    assertProjection(sqlite);
    closeDatabase(db);
    opened.splice(opened.indexOf(db), 1);

    const reopened = open();
    expect(reopened.$client.prepare('SELECT COUNT(*) AS count FROM "__drizzle_migrations"').get()).toEqual({
      count: journal().entries.length,
    });
    assertProjection(reopened.$client);
    reopened.$client.prepare("UPDATE cards SET q = '新的题目' WHERE id = 'c1'").run();
    expect(ftsRows(reopened.$client)[0]?.question).toBe('新的题目');
  });

  it('B-08 backfills an isolated pre-migration copy without rewriting existing rows', () => {
    const path = join(dir, 'legacy.db');
    createPreMigrationDb(path, (sqlite) => {
      addSource(sqlite, { id: 's1', title: '旧来源', kind: 'web' });
      addSource(sqlite, { id: 's2', title: '另一来源', kind: 'pdf' });
      addSection(sqlite, { id: 'ls1', sourceId: 's1', idx: 1 });
      addSection(sqlite, { id: 'ls2', sourceId: 's2', idx: 1 });
      addCard(sqlite, { id: 'c1', sourceId: 's1', sectionId: 'ls1', q: '已采纳可搜', one: '答案' });
      addCard(sqlite, { id: 'c2', sourceId: 's1', sectionId: 'ls1', q: '暂停仍可搜', one: '答案', pausedAt: '2026-12-02T00:00:00.000Z' });
      addCard(sqlite, { id: 'c3', sourceId: 's1', sectionId: 'ls1', q: '待审', status: 'pending' });
      addCard(sqlite, { id: 'c4', sourceId: 's1', sectionId: 'ls1', q: '已丢弃', status: 'discarded' });
      addCard(sqlite, { id: 'c5', sourceId: 's1', sectionId: 'ls1', q: '已删除', deletedAt: '2026-12-02T00:00:00.000Z' });
      addCard(sqlite, { id: 'c6', sourceId: 's1', sectionId: null, q: '无节' });
      addCard(sqlite, { id: 'c7', sourceId: 's1', sectionId: 'ls2', q: '跨来源节' });
      addCard(sqlite, { id: 'c8', sourceId: 's2', sectionId: 'ls2', q: '另一份资料的卡' });
      sqlite
        .prepare("INSERT INTO reviews (id, card_id, rating, reviewed_at) VALUES ('r1', 'c1', 3, '2026-12-02T00:00:00.000Z')")
        .run();
    });
    const raw = new Database(path);
    const before = {
      sources: snapshot(raw, 'sources'),
      cards: snapshot(raw, 'cards'),
      lesson_sections: snapshot(raw, 'lesson_sections'),
      reviews: snapshot(raw, 'reviews'),
    };
    raw.close();

    const db = open('legacy.db');
    expect(ftsRows(db.$client).map((row) => row.cardId)).toEqual(['c1', 'c2', 'c8']);
    assertProjection(db.$client);
    expect(snapshot(db.$client, 'sources')).toBe(before.sources);
    const upgradedCards = db.$client.prepare('SELECT * FROM cards ORDER BY id').all() as Record<string, unknown>[];
    expect(upgradedCards.every((row) => row.marked_at === null)).toBe(true);
    expect(JSON.stringify(upgradedCards.map((row) => { const rest = { ...row }; delete rest.marked_at; return rest; }))).toBe(before.cards);
    expect(snapshot(db.$client, 'lesson_sections')).toBe(before.lesson_sections);
    expect(snapshot(db.$client, 'reviews')).toBe(before.reviews);
    expect(db.$client.prepare('SELECT COUNT(*) AS count FROM "__drizzle_migrations"').get()).toEqual({
      count: 1 + journal().entries.filter((entry) => entry.idx > 4).length,
    });
    closeDatabase(db);
    opened.splice(opened.indexOf(db), 1);

    const reopened = open('legacy.db');
    expect(ftsRows(reopened.$client).map((row) => row.cardId)).toEqual(['c1', 'c2', 'c8']);
    assertProjection(reopened.$client);
    const reopenedCards = reopened.$client.prepare('SELECT * FROM cards ORDER BY id').all() as Record<string, unknown>[];
    expect(reopenedCards.every((row) => row.marked_at === null)).toBe(true);
    expect(JSON.stringify(reopenedCards.map((row) => { const rest = { ...row }; delete rest.marked_at; return rest; }))).toBe(before.cards);
  });

  it('B-08 rolls back a failed migration leaving source data and no partial projection', () => {
    const path = join(dir, 'rollback.db');
    createPreMigrationDb(path, (sqlite) => {
      addSource(sqlite, { id: 's1', title: '迁移前来源' });
      addSection(sqlite, { id: 'ls1', sourceId: 's1' });
      addCard(sqlite, { id: 'c1', sourceId: 's1', sectionId: 'ls1', q: '迁移前题目', one: '迁移前答案' });
    });
    const raw = new Database(path);
    const beforeCards = snapshot(raw, 'cards');
    const beforeSources = snapshot(raw, 'sources');
    raw.close();

    const brokenDir = join(dir, 'broken-drizzle');
    mkdirSync(join(brokenDir, 'meta'), { recursive: true });
    const manifest = journal();
    writeFileSync(join(brokenDir, 'meta', '_journal.json'), JSON.stringify(manifest));
    for (const entry of manifest.entries) {
      let text = readFileSync(join(DRIZZLE_DIR, `${entry.tag}.sql`), 'utf8');
      if (entry.tag === '0005_card_search_fts') {
        text += '\n--> statement-breakpoint\nTHIS IS NOT VALID SQL;';
      }
      writeFileSync(join(brokenDir, `${entry.tag}.sql`), text);
    }

    const target = new Database(path);
    target.pragma('foreign_keys = ON');
    expect(() => migrate(drizzle(target), { migrationsFolder: brokenDir })).toThrow();
    const objects = target
      .prepare("SELECT name FROM sqlite_master WHERE name LIKE 'card_search_%'")
      .all() as { name: string }[];
    expect(objects).toEqual([]);
    expect(target.prepare('SELECT COUNT(*) AS count FROM "__drizzle_migrations"').get()).toEqual({ count: 1 });
    expect(snapshot(target, 'cards')).toBe(beforeCards);
    expect(snapshot(target, 'sources')).toBe(beforeSources);
    target.close();

    const db = open('rollback.db');
    expect(ftsRows(db.$client).map((row) => row.cardId)).toEqual(['c1']);
    assertProjection(db.$client);
  });

  it('B-08 maintains the projection across insert, adopt, edit, title change, delete, pause and sections', () => {
    const db = open();
    const sqlite = db.$client;
    addSource(sqlite, { id: 's1', title: '来源一' });
    addSource(sqlite, { id: 's2', title: '来源二' });
    addSection(sqlite, { id: 'ls1', sourceId: 's1' });
    addSection(sqlite, { id: 'ls2', sourceId: 's2' });

    addCard(sqlite, { id: 'c1', sourceId: 's1', sectionId: 'ls1', q: '待审题', status: 'pending' });
    expect(ftsRows(sqlite)).toEqual([]);
    assertProjection(sqlite);

    sqlite.prepare("UPDATE cards SET status = 'adopted' WHERE id = 'c1'").run();
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c1']);
    const rowid = ftsRows(sqlite)[0]!.rowid;
    sqlite.prepare("UPDATE cards SET paused_at = '2026-12-03T00:00:00.000Z' WHERE id = 'c1'").run();
    expect(ftsRows(sqlite)[0]).toMatchObject({ cardId: 'c1', rowid });
    sqlite.prepare("UPDATE cards SET paused_at = NULL WHERE id = 'c1'").run();
    expect(ftsRows(sqlite)[0]).toMatchObject({ cardId: 'c1', rowid });
    assertProjection(sqlite);

    sqlite
      .prepare("UPDATE cards SET q = '改后题目', one = '改后一句话', pts = ?, deep = '改后深挖' WHERE id = 'c1'")
      .run(JSON.stringify(['改后要点一', '改后要点二']));
    expect(ftsRows(sqlite)[0]).toMatchObject({
      cardId: 'c1',
      question: '改后题目',
      answer: '改后一句话\n改后要点一\n改后要点二\n改后深挖',
      sourceTitle: '来源一',
    });

    addCard(sqlite, { id: 'c2', sourceId: 's2', sectionId: 'ls2', q: '第二来源题', one: '答案' });
    const secondRowid = ftsRows(sqlite).find((row) => row.cardId === 'c2')!.rowid;
    sqlite.prepare("UPDATE sources SET title = '来源一改名' WHERE id = 's1'").run();
    const afterTitle = ftsRows(sqlite);
    expect(afterTitle.find((row) => row.cardId === 'c1')?.sourceTitle).toBe('来源一改名');
    expect(afterTitle.find((row) => row.cardId === 'c2')).toMatchObject({ rowid: secondRowid, sourceTitle: '来源二' });
    assertProjection(sqlite);

    addCard(sqlite, { id: 'c3', sourceId: 's1', sectionId: 'ls1', q: '将丢弃', status: 'pending' });
    sqlite.prepare("UPDATE cards SET status = 'discarded' WHERE id = 'c3'").run();
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c1', 'c2']);
    sqlite.prepare("UPDATE cards SET status = 'adopted' WHERE id = 'c3'").run();
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c1', 'c2', 'c3']);
    sqlite.prepare("UPDATE cards SET deleted_at = '2026-12-04T00:00:00.000Z' WHERE id = 'c3'").run();
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c1', 'c2']);
    sqlite.prepare("UPDATE cards SET deleted_at = NULL WHERE id = 'c3'").run();
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c1', 'c2', 'c3']);
    assertProjection(sqlite);

    addCard(sqlite, { id: 'c4', sourceId: 's1', sectionId: 'ls2', q: '跨来源节转正前' });
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c1', 'c2', 'c3']);
    sqlite.prepare("UPDATE cards SET lesson_section_id = 'ls1' WHERE id = 'c4'").run();
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c1', 'c2', 'c3', 'c4']);
    sqlite.prepare("UPDATE cards SET lesson_section_id = NULL WHERE id = 'c4'").run();
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c1', 'c2', 'c3']);
    assertProjection(sqlite);

    addCard(sqlite, { id: 'c5', sourceId: 's2', sectionId: 'ls1', q: '等待节归属第二来源' });
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c1', 'c2', 'c3']);
    sqlite.prepare("UPDATE lesson_sections SET source_id = 's2' WHERE id = 'ls1'").run();
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c2', 'c5']);
    sqlite.prepare("UPDATE lesson_sections SET source_id = 's1' WHERE id = 'ls1'").run();
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c1', 'c2', 'c3']);
    assertProjection(sqlite);

    sqlite.prepare("DELETE FROM lesson_sections WHERE id = 'ls1'").run();
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c2']);
    assertProjection(sqlite);

    addSource(sqlite, { id: 's3', title: '将删除来源' });
    addSection(sqlite, { id: 'ls3', sourceId: 's3' });
    addCard(sqlite, { id: 'c6', sourceId: 's3', sectionId: 'ls3', q: '随来源删除' });
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c2', 'c6']);
    sqlite.prepare("DELETE FROM sources WHERE id = 's3'").run();
    expect(ftsRows(sqlite).map((row) => row.cardId)).toEqual(['c2']);
    sqlite.prepare("DELETE FROM cards WHERE id = 'c2'").run();
    expect(ftsRows(sqlite)).toEqual([]);
    assertProjection(sqlite);
  });

  it('B-08 leaves canonical rows and projection unchanged when a transaction fails', () => {
    const db = open();
    const sqlite = db.$client;
    addSource(sqlite, { id: 's1', title: '原始来源' });
    addSection(sqlite, { id: 'ls1', sourceId: 's1' });
    addCard(sqlite, { id: 'c1', sourceId: 's1', sectionId: 'ls1', q: '原始题目', one: '原始答案', deep: '原始深挖' });
    const beforeCards = snapshot(sqlite, 'cards');
    const beforeSources = snapshot(sqlite, 'sources');
    const beforeFts = JSON.stringify(ftsRows(sqlite));

    expect(() =>
      sqlite.transaction(() => {
        sqlite.prepare("UPDATE cards SET q = '事务内新题', one = '事务内新答案' WHERE id = 'c1'").run();
        sqlite.prepare("UPDATE sources SET title = '事务内新来源' WHERE id = 's1'").run();
        throw new Error('abort');
      })(),
    ).toThrow('abort');
    expect(snapshot(sqlite, 'cards')).toBe(beforeCards);
    expect(snapshot(sqlite, 'sources')).toBe(beforeSources);
    expect(JSON.stringify(ftsRows(sqlite))).toBe(beforeFts);

    expect(() =>
      sqlite.transaction(() => {
        sqlite.prepare("UPDATE cards SET q = '约束失败前新题' WHERE id = 'c1'").run();
        sqlite.prepare("INSERT INTO cards (id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind, quote, quote_verified, where_kind, status, created_at) VALUES ('c1', 's1', 'ls1', 1, '重复', '', '[]', '', '[]', 1, 'qa', '', 0, 'page', 'adopted', '2026-12-01T00:00:00.000Z')").run();
      })(),
    ).toThrow(/UNIQUE|PRIMARY KEY/);
    expect(snapshot(sqlite, 'cards')).toBe(beforeCards);
    expect(JSON.stringify(ftsRows(sqlite))).toBe(beforeFts);
  });
});

describe('B-09 literal search behavior', () => {
  it('B-09 matches short CJK, mixed-field AND, duplicates and ordinary case folding', () => {
    const db = open();
    const sqlite = db.$client;
    addSource(sqlite, { id: 's1', title: 'Redis 缓存笔记', kind: 'web', createdAt: '2026-12-10T00:00:00.000Z' });
    addSection(sqlite, { id: 'ls1', sourceId: 's1' });
    addSource(sqlite, { id: 's2', title: '缓存机制来源', kind: 'pdf', createdAt: '2026-12-11T00:00:00.000Z' });
    addSection(sqlite, { id: 'ls2', sourceId: 's2' });
    addCard(sqlite, {
      id: 'c1', sourceId: 's1', sectionId: 'ls1', q: '缓存穿透怎么防', one: '布隆过滤器拦住不存在的数据',
      pts: ['先过布隆过滤器', '再查缓存'], deep: '配合 `空值缓存` 防止穿透',
      createdAt: '2026-12-12T00:00:00.000Z',
    });
    addCard(sqlite, {
      id: 'c2', sourceId: 's1', sectionId: 'ls1', q: '浏览器缓存过期', one: '看 Cache-Control 的 max-age',
      createdAt: '2026-12-12T00:00:01.000Z',
    });
    addCard(sqlite, {
      id: 'c3', sourceId: 's2', sectionId: 'ls2', q: '仅来源命中', one: '答案没有关键词',
      createdAt: '2026-12-12T00:00:02.000Z',
    });
    addCard(sqlite, { id: 'c4', sourceId: 's1', sectionId: 'ls1', q: '无关题目', one: '无关答案' });

    expect(searchCards('缓', db).map((hit) => hit.cardId)).toEqual(['c3', 'c2', 'c1', 'c4']);
    expect(searchCards('缓存', db).map((hit) => hit.cardId)).toEqual(['c3', 'c2', 'c1', 'c4']);
    expect(searchCards('缓存 穿透', db).map((hit) => hit.cardId)).toEqual(['c1']);
    expect(searchCards('穿透 布隆', db).map((hit) => hit.cardId)).toEqual(['c1']);
    expect(searchCards('缓存 缓存 缓存', db).map((hit) => hit.cardId)).toEqual(['c3', 'c2', 'c1', 'c4']);
    expect(searchCards('  ', db)).toEqual([]);
    expect(searchCards('', db)).toEqual([]);

    const sourceOnly = searchCards('来源命中', db);
    expect(sourceOnly).toHaveLength(1);
    expect(sourceOnly[0]).toMatchObject({
      cardId: 'c3', sourceId: 's2', sourceTitle: '缓存机制来源', sourceKind: 'pdf',
      sourceImportedAt: '2026-12-11T00:00:00.000Z', title: '仅来源命中', excerpt: '答案没有关键词', answerTab: 'one',
    });
    expect(searchCards('cache-control', db).map((hit) => hit.cardId)).toEqual(['c2']);
    expect(searchCards('CACHE', db).map((hit) => hit.cardId)).toEqual(['c2']);
  });

  it('B-09 treats wildcard, plus, hyphen, quotes and SQL-looking input literally', () => {
    const db = open();
    const sqlite = db.$client;
    addSource(sqlite, { id: 's1', title: '特殊字符来源' });
    addSection(sqlite, { id: 'ls1', sourceId: 's1' });
    addCard(sqlite, { id: 'c1', sourceId: 's1', sectionId: 'ls1', q: '进度 100% 完成', one: '含百分号' });
    addCard(sqlite, { id: 'c2', sourceId: 's1', sectionId: 'ls1', q: '学习 C++ 模板', one: '加号字面' });
    addCard(sqlite, { id: 'c3', sourceId: 's1', sectionId: 'ls1', q: 'HTTP Cache-Control 详解', one: '连字符字面' });
    addCard(sqlite, { id: 'c4', sourceId: 's1', sectionId: 'ls1', q: '他说 "你好"', one: '引号字面' });
    addCard(sqlite, { id: 'c5', sourceId: 's1', sectionId: 'ls1', q: '下划线 foo_bar', one: '通配符字面' });

    expect(searchCards('%', db).map((hit) => hit.cardId)).toEqual(['c1']);
    expect(searchCards('100%', db).map((hit) => hit.cardId)).toEqual(['c1']);
    expect(searchCards('C++', db).map((hit) => hit.cardId)).toEqual(['c2']);
    expect(searchCards('c++', db).map((hit) => hit.cardId)).toEqual(['c2']);
    expect(searchCards('Cache-Control', db).map((hit) => hit.cardId)).toEqual(['c3']);
    expect(searchCards('control', db).map((hit) => hit.cardId)).toEqual(['c3']);
    expect(searchCards('"你好"', db).map((hit) => hit.cardId)).toEqual(['c4']);
    expect(searchCards('"不存在"', db)).toEqual([]);
    expect(searchCards('foo_bar', db).map((hit) => hit.cardId)).toEqual(['c5']);
    expect(searchCards('_', db).map((hit) => hit.cardId)).toEqual(['c5']);
    expect(searchCards('*', db)).toEqual([]);
    expect(searchCards("' OR 1=1 --", db)).toEqual([]);
    expect(searchCards('") MATCH (', db)).toEqual([]);
  });

  it('B-09 matches visible deep text across inline-code boundaries and keeps literal unmatched backticks', () => {
    const db = open();
    const sqlite = db.$client;
    addSource(sqlite, { id: 's1', title: '代码与反引号' });
    addSection(sqlite, { id: 'ls1', sourceId: 's1' });
    addCard(sqlite, {
      id: 'c1', sourceId: 's1', sectionId: 'ls1', q: '代码题', one: '无关',
      pts: ['要点 alpha', '要点 beta'], deep: '调用`useMemo`和`useCallback`缓存计算',
      createdAt: '2026-12-13T00:00:00.000Z',
    });
    addCard(sqlite, {
      id: 'c2', sourceId: 's1', sectionId: 'ls1', q: '反引号题', one: '无关',
      deep: '只有 ` 未配对 反引号',
      createdAt: '2026-12-12T00:00:00.000Z',
    });
    addCard(sqlite, {
      id: 'c3', sourceId: 's1', sectionId: 'ls1', q: '空反引号', one: 'a``b', deep: '',
      createdAt: '2026-12-11T00:00:00.000Z',
    });

    const inline = searchCards('useMemo 和 useCallback', db);
    expect(inline.map((hit) => hit.cardId)).toEqual(['c1']);
    expect(inline[0]).toMatchObject({ answerTab: 'deep' });
    expect(inline[0]!.excerpt).toContain('useMemo和useCallback');
    expect(inline[0]!.excerpt).not.toContain('`');

    const crossing = searchCards('Memo 和 use', db);
    expect(crossing.map((hit) => hit.cardId)).toEqual(['c1']);
    expect(crossing[0]!.excerpt).toContain('Memo和use');

    const acrossBacktick = searchCards('useMemo和use', db);
    expect(acrossBacktick.map((hit) => hit.cardId)).toEqual(['c1']);
    expect(acrossBacktick[0]!.excerpt).toContain('useMemo和use');

    expect(searchCards('beta', db)).toEqual([
      expect.objectContaining({ cardId: 'c1', answerTab: 'pts', excerpt: '要点 beta' }),
    ]);
    expect(searchCards('alpha', db)).toEqual([
      expect.objectContaining({ cardId: 'c1', answerTab: 'pts', excerpt: '要点 alpha' }),
    ]);
    expect(searchCards('代码题', db)).toEqual([
      expect.objectContaining({ cardId: 'c1', answerTab: 'one', excerpt: '无关' }),
    ]);

    const backtick = searchCards('` 未配对', db);
    expect(backtick.map((hit) => hit.cardId)).toEqual(['c2']);
    expect(backtick[0]).toMatchObject({ answerTab: 'deep', excerpt: '只有 ` 未配对 反引号' });
    expect(searchCards('a``b', db).map((hit) => hit.cardId)).toEqual(['c3']);
  });

  it('B-09 searches the whole long answer and centers the FD6 excerpt on the hit', () => {
    const db = open();
    const sqlite = db.$client;
    addSource(sqlite, { id: 's1', title: '长答案来源' });
    addSection(sqlite, { id: 'ls1', sourceId: 's1' });
    const longPoint = `${'甲'.repeat(300)}关键命中${'乙'.repeat(100)}`;
    addCard(sqlite, { id: 'c1', sourceId: 's1', sectionId: 'ls1', q: '长答案题', one: '短句', pts: [longPoint] });
    addCard(sqlite, {
      id: 'c2', sourceId: 's1', sectionId: 'ls1', q: '长一句话题', one: `${'丙'.repeat(200)}尾部内容`, pts: [],
      createdAt: '2026-11-30T00:00:00.000Z',
    });

    const hit = searchCards('关键命中', db);
    expect(hit).toHaveLength(1);
    expect(hit[0]).toMatchObject({ cardId: 'c1', answerTab: 'pts' });
    expect(hit[0]!.excerpt).toContain('关键命中');
    expect(hit[0]!.excerpt.startsWith('…')).toBe(true);
    expect(hit[0]!.excerpt.endsWith('…')).toBe(true);
    expect(Array.from(hit[0]!.excerpt.replaceAll('…', ''))).toHaveLength(160);

    const fallback = searchCards('长一句话', db);
    expect(fallback).toHaveLength(1);
    expect(fallback[0]).toMatchObject({ cardId: 'c2', answerTab: 'one' });
    expect(fallback[0]!.excerpt).toBe(`${'丙'.repeat(160)}…`);
  });

  it('B-09 handles Unicode case folding and FTS folding hazards without misses', () => {
    const db = open();
    const sqlite = db.$client;
    addSource(sqlite, { id: 's1', title: 'Unicode 来源' });
    addSection(sqlite, { id: 'ls1', sourceId: 's1' });
    addCard(sqlite, { id: 'c1', sourceId: 's1', sectionId: 'ls1', q: 'Über Café 指南', one: '德文与重音' });
    addCard(sqlite, { id: 'c2', sourceId: 's1', sectionId: 'ls1', q: 'abcxİdef', one: 'fold hazard' });
    addCard(sqlite, { id: 'c3', sourceId: 's1', sectionId: 'ls1', q: 'kelvin Kabc', one: 'kelvin hazard' });

    expect(searchCards('über café', db).map((hit) => hit.cardId)).toEqual(['c1']);
    expect(searchCards('ÜBER CAFÉ', db).map((hit) => hit.cardId)).toEqual(['c1']);
    expect(searchCards('abcxi', db).map((hit) => hit.cardId)).toEqual(['c2']);
    expect(searchCards('kabc', db).map((hit) => hit.cardId)).toEqual(['c3']);
  });
});

describe('IF-02 search view model and facets', () => {
  it('IF-02 returns deduplicated view-model hits sorted by createdAt desc then cardId asc', () => {
    const db = open();
    const sqlite = db.$client;
    addSource(sqlite, { id: 's1', title: '排序来源', kind: 'text', createdAt: '2026-12-05T01:02:03.000Z' });
    addSection(sqlite, { id: 'ls1', sourceId: 's1' });
    addSection(sqlite, { id: 'ls2', sourceId: 's1', idx: 2 });
    addCard(sqlite, { id: 'b', sourceId: 's1', sectionId: 'ls1', q: '共同题', one: '共同答案', createdAt: '2026-12-02T00:00:00.000Z' });
    addCard(sqlite, { id: 'a', sourceId: 's1', sectionId: 'ls1', q: '共同题二', one: '共同答案', createdAt: '2026-12-02T00:00:00.000Z' });
    addCard(sqlite, { id: 'c', sourceId: 's1', sectionId: 'ls1', q: '共同题三', one: '共同答案', createdAt: '2026-12-01T00:00:00.000Z' });
    addCard(sqlite, { id: 'd', sourceId: 's1', sectionId: 'ls1', q: '共同题四', one: '共同答案', createdAt: '2026-12-03T00:00:00.000Z' });
    addCard(sqlite, { id: 'p1', sourceId: 's1', sectionId: 'ls1', q: '共同待审', status: 'pending' });
    addCard(sqlite, { id: 'p2', sourceId: 's1', sectionId: 'ls1', q: '共同丢弃', status: 'discarded' });
    addCard(sqlite, { id: 'p3', sourceId: 's1', sectionId: 'ls1', q: '共同删除', deletedAt: '2026-12-02T00:00:00.000Z' });
    addCard(sqlite, { id: 'p4', sourceId: 's1', sectionId: null, q: '共同无节' });
    addCard(sqlite, { id: 'p5', sourceId: 's1', sectionId: 'ls2', q: '共同同来源二节' });
    addCard(sqlite, { id: 'p6', sourceId: 's1', sectionId: 'ls1', q: '共同暂停', one: '共同答案', pausedAt: '2026-12-04T00:00:00.000Z', createdAt: '2026-12-04T00:00:00.000Z' });

    const hits = searchCards('共同 共同', db);
    expect(hits.map((hit) => hit.cardId)).toEqual(['p6', 'd', 'a', 'b', 'c', 'p5']);
    expect(Object.keys(hits[0]!)).toEqual([
      'cardId', 'sourceId', 'sourceTitle', 'sourceKind', 'sourceImportedAt', 'title', 'excerpt', 'answerTab',
    ]);
    expect(hits[0]).toMatchObject({
      sourceId: 's1', sourceTitle: '排序来源', sourceKind: 'text',
      sourceImportedAt: '2026-12-05T01:02:03.000Z', title: '共同暂停', excerpt: '共同答案', answerTab: 'one',
    });
  });

  it('B-04 orders facets by first result occurrence and counts by source ID', () => {
    const db = open();
    const sqlite = db.$client;
    addSource(sqlite, { id: 's1', title: '来源一', kind: 'web' });
    addSource(sqlite, { id: 's2', title: '来源二', kind: 'pdf' });
    addSection(sqlite, { id: 'ls1', sourceId: 's1' });
    addSection(sqlite, { id: 'ls2', sourceId: 's2' });
    addCard(sqlite, { id: 'a', sourceId: 's1', sectionId: 'ls1', q: '检索词一', createdAt: '2026-12-03T00:00:00.000Z' });
    addCard(sqlite, { id: 'b', sourceId: 's2', sectionId: 'ls2', q: '检索词二', createdAt: '2026-12-04T00:00:00.000Z' });
    addCard(sqlite, { id: 'c', sourceId: 's2', sectionId: 'ls2', q: '检索词三', createdAt: '2026-12-02T00:00:00.000Z' });
    const hits = searchCards('检索词', db);
    expect(hits.map((hit) => hit.cardId)).toEqual(['b', 'a', 'c']);
    expect(searchSourceOptions(hits)).toEqual([
      { sourceId: 's2', label: '来源二', count: 2 },
      { sourceId: 's1', label: '来源一', count: 1 },
    ]);
  });

  it('B-04 disambiguates duplicate titles by kind and local import minute', () => {
    const db = open();
    const sqlite = db.$client;
    const sameMinuteA = '2026-12-16T02:05:00.000Z';
    const sameMinuteB = '2026-12-16T02:05:30.000Z';
    addSource(sqlite, { id: 'sPdf', title: '缓存笔记', kind: 'pdf', createdAt: sameMinuteA });
    addSource(sqlite, { id: 'sText', title: '缓存笔记', kind: 'text', createdAt: sameMinuteB });
    addSource(sqlite, { id: 'sOther', title: '不同标题 ', kind: 'pdf', createdAt: sameMinuteA });
    addSection(sqlite, { id: 'lsPdf', sourceId: 'sPdf' });
    addSection(sqlite, { id: 'lsText', sourceId: 'sText' });
    addSection(sqlite, { id: 'lsOther', sourceId: 'sOther' });
    addCard(sqlite, { id: 'cPdf', sourceId: 'sPdf', sectionId: 'lsPdf', q: '缓存题 PDF', createdAt: '2026-12-15T00:00:00.000Z' });
    addCard(sqlite, { id: 'cText', sourceId: 'sText', sectionId: 'lsText', q: '缓存题文本', createdAt: '2026-12-16T00:00:00.000Z' });
    addCard(sqlite, { id: 'cOther', sourceId: 'sOther', sectionId: 'lsOther', q: '缓存题其余', createdAt: '2026-12-14T00:00:00.000Z' });

    const options = searchSourceOptions(searchCards('缓存题', db));
    expect(options.map((option) => option.sourceId)).toEqual(['sText', 'sPdf', 'sOther']);
    expect(options[2]!.label).toBe('不同标题 ');
    expect(options[0]!.label).toBe(`缓存笔记 · 文本 · ${localMinute(sameMinuteB)}`);
    expect(options[1]!.label).toBe(`缓存笔记 · PDF · ${localMinute(sameMinuteA)}`);
    expect(new Set(options.map((option) => option.label)).size).toBe(3);
    expect(options.map((option) => option.count)).toEqual([1, 1, 1]);
  });

  it('B-04 appends a stable 1-based suffix when kind and minute still collide', () => {
    const db = open();
    const sqlite = db.$client;
    const stamp = '2026-12-16T02:05:00.000Z';
    addSource(sqlite, { id: 'src-b', title: '缓存笔记', kind: 'pdf', createdAt: stamp });
    addSource(sqlite, { id: 'src-a', title: '缓存笔记', kind: 'pdf', createdAt: stamp });
    addSection(sqlite, { id: 'lsB', sourceId: 'src-b' });
    addSection(sqlite, { id: 'lsA', sourceId: 'src-a' });
    addCard(sqlite, { id: 'cB', sourceId: 'src-b', sectionId: 'lsB', q: '缓存题 B', createdAt: '2026-12-16T00:00:00.000Z' });
    addCard(sqlite, { id: 'cA', sourceId: 'src-a', sectionId: 'lsA', q: '缓存题 A', createdAt: '2026-12-15T00:00:00.000Z' });

    const options = searchSourceOptions(searchCards('缓存题', db));
    const base = `缓存笔记 · PDF · ${localMinute(stamp)}`;
    expect(options).toEqual([
      { sourceId: 'src-b', label: `${base}（2）`, count: 1 },
      { sourceId: 'src-a', label: `${base}（1）`, count: 1 },
    ]);
    const cardByLabel = new Map(options.map((option) => [option.label, option.sourceId]));
    expect(cardByLabel.get(`${base}（1）`)).toBe('src-a');
    expect(cardByLabel.get(`${base}（2）`)).toBe('src-b');
  });
});

describe('IF-04 canonical target eligibility', () => {
  it('IF-04 requires adopted, undeleted and a real section of the same source while keeping paused cards', () => {
    const db = open();
    const sqlite = db.$client;
    addSource(sqlite, { id: 's1' });
    addSource(sqlite, { id: 's2' });
    addSection(sqlite, { id: 'ls1', sourceId: 's1' });
    addSection(sqlite, { id: 'ls2', sourceId: 's2' });
    addCard(sqlite, { id: 'ok', sourceId: 's1', sectionId: 'ls1', q: 'ok' });
    addCard(sqlite, { id: 'paused', sourceId: 's1', sectionId: 'ls1', q: 'paused', pausedAt: '2026-12-02T00:00:00.000Z' });
    addCard(sqlite, { id: 'pending', sourceId: 's1', sectionId: 'ls1', q: 'pending', status: 'pending' });
    addCard(sqlite, { id: 'discarded', sourceId: 's1', sectionId: 'ls1', q: 'discarded', status: 'discarded' });
    addCard(sqlite, { id: 'deleted', sourceId: 's1', sectionId: 'ls1', q: 'deleted', deletedAt: '2026-12-02T00:00:00.000Z' });
    addCard(sqlite, { id: 'none', sourceId: 's1', sectionId: null, q: 'none' });
    addCard(sqlite, { id: 'wrong', sourceId: 's1', sectionId: 'ls2', q: 'wrong' });
    expect(isSearchTargetEligible('s1', 'ok', db)).toBe(true);
    expect(isSearchTargetEligible('s1', 'paused', db)).toBe(true);
    expect(isSearchTargetEligible('s1', 'pending', db)).toBe(false);
    expect(isSearchTargetEligible('s1', 'discarded', db)).toBe(false);
    expect(isSearchTargetEligible('s1', 'deleted', db)).toBe(false);
    expect(isSearchTargetEligible('s1', 'none', db)).toBe(false);
    expect(isSearchTargetEligible('s1', 'wrong', db)).toBe(false);
    expect(isSearchTargetEligible('s2', 'ok', db)).toBe(false);
    expect(isSearchTargetEligible('s1', 'missing', db)).toBe(false);
  });
});
