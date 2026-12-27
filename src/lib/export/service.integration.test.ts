// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
import { closeDatabase, openDatabase } from '@/lib/db/client';
import { generateExport, type ExportError } from './service';
import { MAX_DB_SNAPSHOT_BYTES } from '@/lib/db/export-snapshot';

const ACCESS_URL = 'https://docs.example.test/private.pdf?access=allow-literal-42&expires=999';
const LITERAL_Q = '卡片题目：字面敏感样式文本 AKIA-0000-EXAMPLE / bearer-123 / 原文不改写';
const LITERAL_ONE = '速记答案：含"引号",逗号\n第二行 #保持';

let root = '';
let tmpBase = '';
let savedDb: string | undefined;
let savedTmp: string | undefined;

function tempEntries(): string[] {
  return existsSync(tmpBase) ? readdirSync(tmpBase) : [];
}

function unzipStore(buffer: Buffer): Map<string, Buffer> {
  const eocd = buffer.length - 22;
  expect(buffer.readUInt32LE(eocd)).toBe(0x06054b50);
  const count = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  const entries = new Map<string, Buffer>();
  for (let index = 0; index < count; index += 1) {
    expect(buffer.readUInt32LE(cursor)).toBe(0x02014b50);
    const method = buffer.readUInt16LE(cursor + 10);
    const size = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('ascii');
    cursor += 46 + nameLength + extraLength + commentLength;
    expect(method).toBe(0);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    entries.set(name, buffer.subarray(start, start + size));
  }
  return entries;
}

function createSmallDb(path: string): void {
  const db = openDatabase(path);
  try {
    db.$client.pragma('wal_autocheckpoint = 0');
    db.$client.prepare(
      `INSERT INTO sources (id, deck_id, kind, title, url, file_name, material, status, fail_reason, progress, page, pages, options, created_at)
       VALUES ('src-1', NULL, 'web', 'WAL 来源', ?, NULL, 'qa', 'ready', NULL, 100, NULL, NULL, '{"deck":"auto"}', '2026-12-17T00:00:00.000Z')`,
    ).run(ACCESS_URL);
    db.$client.prepare(
      `INSERT INTO cards (id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind, quote,
        quote_before, quote_after, quote_verified, where_kind, where_n, where_title, where_page, status, created_at,
        adopted_at, paused_at, deleted_at)
       VALUES ('card-1', 'src-1', NULL, 1, ?, ?, '[]', '', '[]', 1, 'qa', '', '', '', 0, 'section', NULL, NULL, NULL,
        'adopted', '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z', NULL, NULL)`,
    ).run(LITERAL_Q, LITERAL_ONE);
    db.$client.prepare(
      `INSERT INTO reviews (id, card_id, rating, reviewed_at) VALUES ('rev-1', 'card-1', 3, '2026-12-17T00:00:00.000Z')`,
    ).run();
  } finally {
    closeDatabase(db);
  }
}

function createSizedDb(path: string, targetPages: number): void {
  const migrated = openDatabase(path);
  closeDatabase(migrated);
  const db = new Database(path);
  try {
    db.pragma('journal_mode = DELETE');
    const pageSize = db.pragma('page_size', { simple: true }) as number;
    db.exec("INSERT INTO sources (id, deck_id, kind, title, status, progress, created_at) VALUES ('src-big', NULL, 'text', 'big', 'ready', 0, '2026-12-17T00:00:00.000Z')");
    db.exec("INSERT INTO source_texts (source_id, text, chars) VALUES ('src-big', zeroblob(0), 0)");
    db.prepare(
      `INSERT INTO cards (id, source_id, idx, q, one, pts, deep, followups, difficulty, kind, quote, quote_before, quote_after, quote_verified, where_kind, status, created_at)
       VALUES ('card-big', 'src-big', 1, '少量题', '少量答', '[]', '', '[]', 1, 'qa', '', '', '', 0, 'section', 'adopted', '2026-12-17T00:00:00.000Z')`,
    ).run();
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
  root = mkdtempSync(join(tmpdir(), 'shixi-export-integration-'));
  tmpBase = join(root, 'tmp');
  mkdirSync(tmpBase, { mode: 0o700 });
  savedDb = process.env.SHIXI_DB;
  savedTmp = process.env.TMPDIR;
  process.env.TMPDIR = tmpBase;
  process.env.SHIXI_DB = join(root, 'shixi.db');
});

afterEach(() => {
  if (savedDb === undefined) delete process.env.SHIXI_DB;
  else process.env.SHIXI_DB = savedDb;
  if (savedTmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = savedTmp;
  fsControl.failPrefix = null;
  fsControl.rmAttempts = [];
  rmSync(root, { recursive: true, force: true });
});

const signal = () => new AbortController().signal;

describe('P1-07 service + adapter + format integration (B-06/B-10/OD1/OD2)', () => {
  it('B-06/B-10 delivers both formats with original private content unchanged and no environment markers', async () => {
    createSmallDb(process.env.SHIXI_DB as string);
    const envMarker = 'env-marker-test-4f8a';
    const previous = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = envMarker;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const backup = await generateExport('backup', signal());
      expect(backup.filename).toMatch(/^shixi-backup-\d{8}T\d{6}Z\.zip$/);
      const entries = unzipStore(Buffer.from(backup.bytes));
      expect([...entries.keys()]).toEqual(['shixi.sqlite', 'shixi.json']);
      const snapshotText = entries.get('shixi.sqlite')?.toString('utf8') ?? '';
      expect(snapshotText).toContain(ACCESS_URL);
      expect(snapshotText).toContain(LITERAL_Q);
      const json = JSON.parse(entries.get('shixi.json')?.toString('utf8') ?? '{}') as {
        schemaVersion: number;
        sources: Record<string, unknown>[];
        cards: Record<string, unknown>[];
        reviews: Record<string, unknown>[];
      };
      expect(json.schemaVersion).toBe(1);
      expect(json.sources[0]).toMatchObject({ id: 'src-1', url: ACCESS_URL, options: '{"deck":"auto"}' });
      expect(json.cards[0]).toMatchObject({ id: 'card-1', q: LITERAL_Q, one: LITERAL_ONE });
      expect(json.reviews[0]).toMatchObject({ id: 'rev-1', card_id: 'card-1', rating: 3 });
      for (const marker of [envMarker]) {
        expect(Buffer.from(backup.bytes).toString('utf8')).not.toContain(marker);
      }

      const csv = await generateExport('csv', signal());
      expect(csv.filename).toMatch(/^shixi-anki-\d{8}T\d{6}Z\.csv$/);
      const expectedCsv = [
        '#separator:Comma',
        '#html:false',
        '#columns:Front,Back',
        `"${LITERAL_Q}","${LITERAL_ONE.replaceAll('"', '""')}"`,
      ].join('\r\n');
      expect(Buffer.from(csv.bytes).toString('utf8')).toBe(expectedCsv);
      expect(JSON.stringify(csv)).not.toContain(envMarker);
      expect(log).not.toHaveBeenCalled();
      expect(errorLog).not.toHaveBeenCalled();
      expect(tempEntries()).toEqual([]);
      // The live database itself is untouched.
      const live = new Database(process.env.SHIXI_DB as string, { readonly: true });
      try {
        expect((live.prepare('SELECT count(*) AS c FROM cards').get() as { c: number }).c).toBe(1);
      } finally {
        live.close();
      }
    } finally {
      if (previous === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previous;
    }
  });

  it('B-11 rejects backup over 64 MiB with 413 while still delivering the small CSV, without retry, truncation or data loss', async () => {
    const dbPath = process.env.SHIXI_DB as string;
    createSizedDb(dbPath, MAX_DB_SNAPSHOT_BYTES / 4096 + 1);
    const sizeBefore = statSync(dbPath).size;
    const failure = await generateExport('backup', signal()).catch((error) => error as ExportError);
    expect(failure).toMatchObject({ status: 413, message: 'EXPORT_FAILED' });
    expect(tempEntries()).toEqual([]);
    // An explicit repeat fails the same way; the source database is not modified.
    await expect(generateExport('backup', signal())).rejects.toMatchObject({ status: 413 });
    expect(statSync(dbPath).size).toBe(sizeBefore);
    expect(tempEntries()).toEqual([]);

    const csv = await generateExport('csv', signal());
    const text = Buffer.from(csv.bytes).toString('utf8');
    expect(text).toBe('#separator:Comma\r\n#html:false\r\n#columns:Front,Back\r\n"少量题","少量答"');
    expect(tempEntries()).toEqual([]);
    const again = await generateExport('csv', signal());
    expect(Buffer.from(again.bytes).equals(Buffer.from(csv.bytes))).toBe(true);
    expect(statSync(dbPath).size).toBe(sizeBefore);
  }, 60000);

  it('B-09/B-10 cleans up behind a failed real backup when the schema is unauthorized and maps it to 500', async () => {
    createSmallDb(process.env.SHIXI_DB as string);
    const raw = new Database(process.env.SHIXI_DB as string);
    try {
      raw.exec('ALTER TABLE cards ADD COLUMN secret_credential text');
    } finally {
      raw.close();
    }
    const backupFailure = await generateExport('backup', signal()).catch((error) => error as ExportError);
    expect(backupFailure).toMatchObject({ status: 500, message: 'EXPORT_FAILED' });
    expect(tempEntries()).toEqual([]);
    const csvFailure = await generateExport('csv', signal()).catch((error) => error as ExportError);
    expect(csvFailure).toMatchObject({ status: 500, message: 'EXPORT_FAILED' });
    expect(tempEntries()).toEqual([]);
    // Source database remains intact and unchanged after the refusals.
    const live = new Database(process.env.SHIXI_DB as string, { readonly: true });
    try {
      expect((live.prepare('SELECT count(*) AS c FROM cards').get() as { c: number }).c).toBe(1);
    } finally {
      live.close();
    }
  });

  it('rejects a blank card through the service with 500 and no partial output', async () => {
    createSmallDb(process.env.SHIXI_DB as string);
    const db = openDatabase(process.env.SHIXI_DB as string);
    try {
      db.$client.prepare(
        `INSERT INTO cards (id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind, quote,
          quote_before, quote_after, quote_verified, where_kind, status, created_at)
         VALUES ('card-blank', 'src-1', NULL, 2, '   ', '答', '[]', '', '[]', 1, 'qa', '', '', '', 0, 'section', 'adopted', '2026-12-17T00:00:00.000Z')`,
      ).run();
    } finally {
      closeDatabase(db);
    }
    const failure = await generateExport('csv', signal()).catch((error) => error as ExportError);
    expect(failure).toMatchObject({ status: 500, message: 'EXPORT_FAILED' });
    expect(tempEntries()).toEqual([]);
    // Backup of the same database is unaffected by CSV eligibility.
    const backup = await generateExport('backup', signal());
    expect(backup.byteLength).toBeGreaterThan(0);
    expect(tempEntries()).toEqual([]);
  });

  it('fails generateExport without bytes when removing its request directory fails, and touches no other directory', async () => {
    createSmallDb(process.env.SHIXI_DB as string);
    const sibling = join(tmpBase, 'keep-sibling');
    mkdirSync(sibling, { mode: 0o700 });
    fsControl.failPrefix = join(tmpBase, 'shixi-export-');
    fsControl.rmAttempts = [];
    try {
      const failure = await generateExport('backup', signal()).catch((error) => error as ExportError);
      expect(failure).toMatchObject({ status: 500, message: 'EXPORT_FAILED' });
      expect(failure).not.toHaveProperty('bytes');
      expect(fsControl.rmAttempts.length).toBeGreaterThanOrEqual(2);
      expect(fsControl.rmAttempts.every((target) => target.startsWith(fsControl.failPrefix as string))).toBe(true);
      const leftover = tempEntries().filter((name) => name.startsWith('shixi-export-'));
      expect(leftover).toHaveLength(1);
      expect(existsSync(join(tmpBase, leftover[0], 'snapshot', 'shixi.sqlite'))).toBe(true);
      expect(existsSync(sibling)).toBe(true);
      const csv = await generateExport('csv', signal());
      expect(csv.byteLength).toBeGreaterThan(0);
    } finally {
      fsControl.failPrefix = null;
      for (const name of tempEntries().filter((entry) => entry.startsWith('shixi-export-'))) {
        rmSync(join(tmpBase, name), { recursive: true, force: true });
      }
    }
  });

  it('maps an injected SQLITE_FULL backup failure to 500 without partial output and cleans its request directory', async () => {
    const dbPath = process.env.SHIXI_DB as string;
    createSmallDb(dbPath);
    const before = readFileSync(dbPath);
    const proto = Database.prototype as unknown as { backup: (...args: unknown[]) => Promise<unknown> };
    const originalBackup = proto.backup;
    let attempts = 0;
    proto.backup = async function diskFullBackup() {
      attempts += 1;
      throw Object.assign(new Error('SQLITE_FULL: database or disk is full'), { code: 'SQLITE_FULL' });
    };
    try {
      const failure = await generateExport('backup', signal()).catch((error) => error as ExportError);
      expect(attempts).toBe(1);
      expect(failure).toMatchObject({ status: 500, message: 'EXPORT_FAILED' });
      expect(failure).not.toHaveProperty('bytes');
      expect(tempEntries()).toEqual([]);
      expect(readFileSync(dbPath).equals(before)).toBe(true);
      const csv = await generateExport('csv', signal());
      expect(csv.byteLength).toBeGreaterThan(0);
      expect(tempEntries()).toEqual([]);
    } finally {
      proto.backup = originalBackup;
    }
  });
});
