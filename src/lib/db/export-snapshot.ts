import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { databasePath } from './client';

export type ExportKind = 'backup' | 'csv';

export const MIB = 1_048_576;
/** Full backup snapshot limit (source preflight and finalized snapshot). */
export const MAX_DB_SNAPSHOT_BYTES = 64 * MIB;
/** Completed export artifact limit (ZIP or CSV, inclusive). */
export const MAX_EXPORT_ARTIFACT_BYTES = 128 * MIB;

export type JsonExportRow = Record<string, unknown>;

export interface BackupExportData {
  kind: 'backup';
  snapshot: Uint8Array;
  sources: JsonExportRow[];
  cards: JsonExportRow[];
  reviews: JsonExportRow[];
}

export interface CsvExportRow {
  q: string;
  one: string;
}

export interface CsvExportData {
  kind: 'csv';
  segments: CsvExportRow[][];
}

export type ExportData = BackupExportData | CsvExportData;

export type ExportSnapshotReason = 'schema' | 'limit' | 'invalid' | 'integrity' | 'aborted';

export class ExportSnapshotError extends Error {
  constructor(readonly reason: ExportSnapshotReason) {
    super(`export snapshot rejected: ${reason}`);
    this.name = 'ExportSnapshotError';
  }
}

const SOURCE_COLUMNS = [
  'id', 'deck_id', 'kind', 'title', 'url', 'file_name', 'material', 'status', 'fail_reason',
  'progress', 'page', 'pages', 'options', 'created_at',
] as const;

const CARD_COLUMNS = [
  'id', 'source_id', 'lesson_section_id', 'idx', 'q', 'one', 'pts', 'deep', 'followups',
  'difficulty', 'kind', 'quote', 'quote_before', 'quote_after', 'quote_verified', 'where_kind',
  'where_n', 'where_title', 'where_page', 'status', 'created_at', 'edited_at', 'followup_key',
  'paused_at', 'deleted_at', 'adopted_at', 'due', 'stability', 'difficulty_fsrs', 'elapsed_days',
  'scheduled_days', 'learning_steps', 'reps', 'lapses', 'state', 'last_review',
] as const;

const REVIEW_COLUMNS = [
  'id', 'card_id', 'rating', 'reviewed_at', 'state', 'due', 'stability', 'difficulty',
  'elapsed_days', 'last_elapsed_days', 'scheduled_days', 'review',
] as const;

const CSV_DIRECTIVE_BYTES = Buffer.byteLength('#separator:Comma\r\n#html:false\r\n#columns:Front,Back', 'utf8');

type ColumnFingerprint = [name: string, type: string, notnull: number, dflt: string | null, pk: number, hidden: number];

interface TableFingerprint {
  columns: ColumnFingerprint[];
  fks: string[];
}

// Fixed release contract: includes the additive browser-scoped review session
// table in the SQLite replica, not in public JSON or CSV. Unknown schema still fails closed.
// Never learned from the database being exported.
const EXPECTED_TABLES: Record<string, TableFingerprint> = {
  cards: {
    columns: [
      ['id', 'TEXT', 1, null, 1, 0],
      ['source_id', 'TEXT', 1, null, 0, 0],
      ['lesson_section_id', 'TEXT', 0, null, 0, 0],
      ['idx', 'INTEGER', 1, null, 0, 0],
      ['q', 'TEXT', 1, null, 0, 0],
      ['one', 'TEXT', 1, null, 0, 0],
      ['pts', 'TEXT', 1, null, 0, 0],
      ['deep', 'TEXT', 1, null, 0, 0],
      ['followups', 'TEXT', 1, null, 0, 0],
      ['difficulty', 'INTEGER', 1, null, 0, 0],
      ['kind', 'TEXT', 1, null, 0, 0],
      ['quote', 'TEXT', 1, null, 0, 0],
      ['quote_before', 'TEXT', 1, "''", 0, 0],
      ['quote_after', 'TEXT', 1, "''", 0, 0],
      ['quote_verified', 'INTEGER', 1, 'false', 0, 0],
      ['where_kind', 'TEXT', 1, null, 0, 0],
      ['where_n', 'INTEGER', 0, null, 0, 0],
      ['where_title', 'TEXT', 0, null, 0, 0],
      ['where_page', 'INTEGER', 0, null, 0, 0],
      ['status', 'TEXT', 1, null, 0, 0],
      ['created_at', 'TEXT', 1, null, 0, 0],
      ['adopted_at', 'TEXT', 0, null, 0, 0],
      ['due', 'TEXT', 0, null, 0, 0],
      ['stability', 'REAL', 0, null, 0, 0],
      ['difficulty_fsrs', 'REAL', 0, null, 0, 0],
      ['elapsed_days', 'INTEGER', 0, null, 0, 0],
      ['scheduled_days', 'INTEGER', 0, null, 0, 0],
      ['learning_steps', 'INTEGER', 0, null, 0, 0],
      ['reps', 'INTEGER', 0, null, 0, 0],
      ['lapses', 'INTEGER', 0, null, 0, 0],
      ['state', 'INTEGER', 0, null, 0, 0],
      ['last_review', 'TEXT', 0, null, 0, 0],
      ['edited_at', 'TEXT', 0, null, 0, 0],
      ['followup_key', 'TEXT', 0, null, 0, 0],
      ['paused_at', 'TEXT', 0, null, 0, 0],
      ['deleted_at', 'TEXT', 0, null, 0, 0],
      ['marked_at', 'TEXT', 0, null, 0, 0],
    ],
    fks: [
      'lesson_sections|lesson_section_id|id|NO ACTION|SET NULL|NONE',
      'sources|source_id|id|NO ACTION|CASCADE|NONE',
    ],
  },
  decks: {
    columns: [
      ['id', 'TEXT', 1, null, 1, 0],
      ['name', 'TEXT', 1, null, 0, 0],
      ['name_key', 'TEXT', 1, null, 0, 0],
      ['created_at', 'TEXT', 1, null, 0, 0],
    ],
    fks: [],
  },
  lesson_sections: {
    columns: [
      ['id', 'TEXT', 1, null, 1, 0],
      ['source_id', 'TEXT', 1, null, 0, 0],
      ['idx', 'INTEGER', 1, null, 0, 0],
      ['title', 'TEXT', 1, null, 0, 0],
    ],
    fks: ['sources|source_id|id|NO ACTION|CASCADE|NONE'],
  },
  lessons: {
    columns: [
      ['source_id', 'TEXT', 1, null, 1, 0],
      ['summary', 'TEXT', 1, null, 0, 0],
    ],
    fks: ['sources|source_id|id|NO ACTION|CASCADE|NONE'],
  },
  review_sessions: {
    columns: [
      ['browser_digest', 'TEXT', 1, null, 1, 0],
      ['session_id', 'TEXT', 1, null, 0, 0],
      ['day', 'TEXT', 1, null, 0, 0],
      ['queue', 'TEXT', 1, null, 0, 0],
      ['cursor', 'INTEGER', 1, null, 0, 0],
      ['revision', 'INTEGER', 1, null, 0, 0],
      ['first_ratings', 'TEXT', 1, null, 0, 0],
      ['last_step', 'TEXT', 0, null, 0, 0],
    ],
    fks: [],
  },
  reviews: {
    columns: [
      ['id', 'TEXT', 1, null, 1, 0],
      ['card_id', 'TEXT', 1, null, 0, 0],
      ['rating', 'INTEGER', 1, null, 0, 0],
      ['reviewed_at', 'TEXT', 1, null, 0, 0],
      ['state', 'INTEGER', 0, null, 0, 0],
      ['due', 'TEXT', 0, null, 0, 0],
      ['stability', 'REAL', 0, null, 0, 0],
      ['difficulty', 'REAL', 0, null, 0, 0],
      ['elapsed_days', 'INTEGER', 0, null, 0, 0],
      ['last_elapsed_days', 'INTEGER', 0, null, 0, 0],
      ['scheduled_days', 'INTEGER', 0, null, 0, 0],
      ['review', 'TEXT', 0, null, 0, 0],
    ],
    fks: ['cards|card_id|id|NO ACTION|CASCADE|NONE'],
  },
  runs: {
    columns: [
      ['id', 'TEXT', 1, null, 1, 0],
      ['source_id', 'TEXT', 1, null, 0, 0],
      ['started_at', 'TEXT', 1, null, 0, 0],
      ['finished_at', 'TEXT', 0, null, 0, 0],
      ['status', 'TEXT', 1, null, 0, 0],
      ['log', 'TEXT', 1, "'[]'", 0, 0],
      ['seconds', 'REAL', 0, null, 0, 0],
      ['cost_usd', 'REAL', 0, null, 0, 0],
      ['usage', 'TEXT', 0, null, 0, 0],
      ['kind', 'TEXT', 1, "'import'", 0, 0],
      ['browser_attempted_at', 'TEXT', 0, null, 0, 0],
    ],
    fks: ['sources|source_id|id|NO ACTION|CASCADE|NONE'],
  },
  settings: {
    columns: [
      ['id', 'INTEGER', 1, null, 1, 0],
      ['theme', 'TEXT', 1, "'system'", 0, 0],
      ['font_scale', 'REAL', 1, '1', 0, 0],
      ['daily_new_limit', 'INTEGER', 1, '20', 0, 0],
      ['max_interval_days', 'INTEGER', 1, '365', 0, 0],
      ['model_id', 'TEXT', 0, null, 0, 0],
      ['updated_at', 'TEXT', 1, null, 0, 0],
    ],
    fks: [],
  },
  source_sections: {
    columns: [
      ['id', 'TEXT', 1, null, 1, 0],
      ['source_id', 'TEXT', 1, null, 0, 0],
      ['idx', 'INTEGER', 1, null, 0, 0],
      ['title', 'TEXT', 1, null, 0, 0],
      ['start', 'INTEGER', 1, null, 0, 0],
      ['end', 'INTEGER', 1, null, 0, 0],
      ['page_start', 'INTEGER', 0, null, 0, 0],
      ['page_end', 'INTEGER', 0, null, 0, 0],
    ],
    fks: ['sources|source_id|id|NO ACTION|CASCADE|NONE'],
  },
  source_texts: {
    columns: [
      ['source_id', 'TEXT', 1, null, 1, 0],
      ['text', 'TEXT', 1, null, 0, 0],
      ['chars', 'INTEGER', 1, null, 0, 0],
    ],
    fks: ['sources|source_id|id|NO ACTION|CASCADE|NONE'],
  },
  sources: {
    columns: [
      ['id', 'TEXT', 1, null, 1, 0],
      ['deck_id', 'TEXT', 0, null, 0, 0],
      ['kind', 'TEXT', 1, null, 0, 0],
      ['title', 'TEXT', 1, null, 0, 0],
      ['url', 'TEXT', 0, null, 0, 0],
      ['file_name', 'TEXT', 0, null, 0, 0],
      ['material', 'TEXT', 0, null, 0, 0],
      ['status', 'TEXT', 1, null, 0, 0],
      ['fail_reason', 'TEXT', 0, null, 0, 0],
      ['progress', 'INTEGER', 1, '0', 0, 0],
      ['page', 'INTEGER', 0, null, 0, 0],
      ['pages', 'INTEGER', 0, null, 0, 0],
      ['options', 'TEXT', 0, null, 0, 0],
      ['created_at', 'TEXT', 1, null, 0, 0],
    ],
    fks: ['decks|deck_id|id|NO ACTION|NO ACTION|NONE'],
  },
  __drizzle_migrations: {
    columns: [
      ['id', 'SERIAL', 0, null, 1, 0],
      ['hash', 'TEXT', 1, null, 0, 0],
      ['created_at', 'numeric', 0, null, 0, 0],
    ],
    fks: [],
  },
};

const EXPECTED_PINNED_SQL = new Map<string, string>([
  ['table|review_sessions|review_sessions|named', '2c7e7db66ab2abed1abc53a36c9bcd232e0e5986e0bed42d48746b68f06e1ec3'],
  ["table|card_search_fts|card_search_fts|named", '83a840cc6d43c0ddb54c9e0a96d1d5ce09a7a6896d57c79e67558fbb92f97991'],
  ["table|card_search_fts_config|card_search_fts_config|named", '6c432ae7d01c0dba26d2e8122d7b6171644757aa5f18d3983c16520624eac335'],
  ["table|card_search_fts_content|card_search_fts_content|named", 'd00a50929e9693300ecdf6532c39c6bc23486e60528153c6694ee2a5532d01a2'],
  ["table|card_search_fts_data|card_search_fts_data|named", '0011871bad2ba7c08a61d12a5f4325c1ae21c61012eedff3b0b5f448baacdcd3'],
  ["table|card_search_fts_docsize|card_search_fts_docsize|named", 'b4855aae61eea5143b402eaf9015811e273882ff55a3fb70e4f194b494bee4c2'],
  ["table|card_search_fts_idx|card_search_fts_idx|named", 'd6ea5ccf07dab9ed8e7baafcc9cc1ac7fe10f3162a8968a81651410b42ed84dc'],
  ["trigger|card_search_cards_delete|cards|named", '5e80485c1043b8055d27bdacd50f5d5c0075ca5af04739439427aad15c7941b8'],
  ["trigger|card_search_cards_insert|cards|named", '390e9d94cb5026c09a756a578f05bd06bfe2c284a4b7c95ba62b2a3c63394910'],
  ["trigger|card_search_cards_update|cards|named", '54de1c86da4228fd854fc607c246542aed70be318fed56e6c535d90f3cf3fa2b'],
  ["trigger|card_search_lesson_sections_delete|lesson_sections|named", '552ef8c1ab6e48b5ac12512b522e84caa3ca6126a518219f8be99860d1789afd'],
  ["trigger|card_search_lesson_sections_update|lesson_sections|named", 'd695e2f99d571aabd89f99409e92046c242ed0a76df208c1d823be305ac02c9a'],
  ["trigger|card_search_sources_delete|sources|named", 'a25aa852db4ec48e6d9bd8f2c34169349e595a8177b5a1ef4feab44e203fe2d3'],
  ["trigger|card_search_sources_update|sources|named", '324f305d89a675e2e4b6e28dd0950b11f52b19be46c1659e558c76eb2610c82e'],
  ["view|card_search_projection|card_search_projection|named", '5e34bc78738fff2dbf6b83e1aa22518744c2d373de22f307535f7fe7e76c1881'],
]);

const EXPECTED_OBJECTS = new Set<string>([
  ...EXPECTED_PINNED_SQL.keys(),
  'index|cards_followup_key_idx|cards|named',
  'index|cards_source_status_idx|cards|named',
  'index|cards_status_due_idx|cards|named',
  'index|decks_name_key_unique|decks|named',
  'index|lesson_sections_source_idx_idx|lesson_sections|named',
  'index|reviews_reviewed_at_idx|reviews|named',
  'index|source_sections_source_idx_idx|source_sections|named',
  'index|sources_created_at_idx|sources|named',
  'index|sqlite_autoindex___drizzle_migrations_1|__drizzle_migrations|auto',
  'index|sqlite_autoindex_cards_1|cards|auto',
  'index|sqlite_autoindex_decks_1|decks|auto',
  'index|sqlite_autoindex_lesson_sections_1|lesson_sections|auto',
  'index|sqlite_autoindex_lessons_1|lessons|auto',
  'index|sqlite_autoindex_review_sessions_1|review_sessions|auto',
  'index|sqlite_autoindex_reviews_1|reviews|auto',
  'index|sqlite_autoindex_runs_1|runs|auto',
  'index|sqlite_autoindex_source_sections_1|source_sections|auto',
  'index|sqlite_autoindex_source_texts_1|source_texts|auto',
  'index|sqlite_autoindex_sources_1|sources|auto',
  'table|__drizzle_migrations|__drizzle_migrations|named',
  'table|cards|cards|named',
  'table|decks|decks|named',
  'table|lesson_sections|lesson_sections|named',
  'table|lessons|lessons|named',
  'table|reviews|reviews|named',
  'table|runs|runs|named',
  'table|settings|settings|named',
  'table|source_sections|source_sections|named',
  'table|source_texts|source_texts|named',
  'table|sources|sources|named',
]);

const EXPECTED_MIGRATIONS: [string, number][] = [
  ['7928aebcd534e820af762fe73c7f9cda2072f6ea2fccfcd09b5a0ce7f5697a19', 1796353818719],
  ['e2b0de287ac985286c764cf1a216227d525aa53e02aad1980f4061f9a8894244', 1796701276784],
  ['46aad6047c6aeaa6e016e4b5d704032d69de5dfe0d076a6cf086b250183dbbbf', 1796712015740],
  ['feab0f44807d08e82ab2f082ec858a62754c0190923260b83f84950fc131038f', 1796894494994],
  ['b01198098cab84282095f8d5301ce16cca075d28053c9a3990f6d4cd7608e13e', 1797313690320],
  ['e9b78a8f0dda65e4048429817db9988bdf43fe3bdc73402e5d4e2cd7723fcebd', 1797388144021],
  ['56de804921ab201b584a41ac17813b0b1a4a0f334298a3a92f4e8d8b6c723d3c', 1797405833342],
  ['ea268b5d9a7be671d2b9a92070c01d4c6c9322641c4516835f65d195ee57239a', 1797671582387],
  ['e7e2d52ff83e81419719a1c5186e479ac5c9afb7c6b2168070f781f8c117e045', 1798423306971],
];

interface SchemaObjectRow {
  type: string;
  name: string;
  tbl_name: string;
  sql: string | null;
}

interface ColumnInfoRow {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
  hidden: number;
}

interface ForeignKeyRow {
  table: string;
  from: string;
  to: string;
  on_update: string;
  on_delete: string;
  match: string;
}

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function validateSchema(db: Database.Database): void {
  const objects = db
    .prepare('SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name')
    .all() as SchemaObjectRow[];
  if (objects.length !== EXPECTED_OBJECTS.size) throw new ExportSnapshotError('schema');
  const seen = new Set<string>();
  for (const object of objects) {
    const kind = object.sql === null ? 'auto' : 'named';
    const key = `${object.type}|${object.name}|${object.tbl_name}|${kind}`;
    if (!EXPECTED_OBJECTS.has(key) || seen.has(key)) throw new ExportSnapshotError('schema');
    seen.add(key);
    const sqlHash = EXPECTED_PINNED_SQL.get(key);
    if (sqlHash !== undefined) {
      if (object.sql === null || createHash('sha256').update(object.sql).digest('hex') !== sqlHash) {
        throw new ExportSnapshotError('schema');
      }
      continue;
    }
    if (object.type !== 'table' && object.type !== 'index') throw new ExportSnapshotError('schema');
    if (object.type === 'table' && object.sql === null) throw new ExportSnapshotError('schema');
  }
  if (seen.size !== EXPECTED_OBJECTS.size) throw new ExportSnapshotError('schema');

  for (const [table, expected] of Object.entries(EXPECTED_TABLES)) {
    const columns = db.prepare(`PRAGMA table_xinfo(${quoteIdent(table)})`).all() as ColumnInfoRow[];
    if (columns.length !== expected.columns.length) throw new ExportSnapshotError('schema');
    for (let index = 0; index < expected.columns.length; index += 1) {
      const actual = columns[index];
      const wanted = expected.columns[index];
      if (
        !actual
        || actual.name !== wanted[0]
        || actual.type !== wanted[1]
        || actual.notnull !== wanted[2]
        || actual.dflt_value !== wanted[3]
        || actual.pk !== wanted[4]
        || actual.hidden !== wanted[5]
      ) {
        throw new ExportSnapshotError('schema');
      }
    }
    const fks = db.prepare(`PRAGMA foreign_key_list(${quoteIdent(table)})`).all() as ForeignKeyRow[];
    const normalized = fks
      .map((fk) => `${fk.table}|${fk.from}|${fk.to}|${fk.on_update}|${fk.on_delete}|${fk.match}`)
      .sort();
    if (normalized.length !== expected.fks.length) throw new ExportSnapshotError('schema');
    for (let index = 0; index < expected.fks.length; index += 1) {
      if (normalized[index] !== expected.fks[index]) throw new ExportSnapshotError('schema');
    }
  }

  const migrations = db
    .prepare('SELECT id, hash, created_at FROM "__drizzle_migrations" ORDER BY created_at')
    .all() as { id: unknown; hash: unknown; created_at: unknown }[];
  if (migrations.length !== EXPECTED_MIGRATIONS.length) throw new ExportSnapshotError('schema');
  for (let index = 0; index < EXPECTED_MIGRATIONS.length; index += 1) {
    const row = migrations[index];
    const wanted = EXPECTED_MIGRATIONS[index];
    if (!row || row.id !== null || row.hash !== wanted[0] || row.created_at !== wanted[1]) {
      throw new ExportSnapshotError('schema');
    }
  }
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new ExportSnapshotError('aborted');
}

function readJsonRows(
  db: Database.Database,
  table: 'sources' | 'cards' | 'reviews',
  columns: readonly string[],
  signal: AbortSignal,
): JsonExportRow[] {
  const select = columns.map(quoteIdent).join(', ');
  const statement = db.prepare(`SELECT ${select} FROM ${quoteIdent(table)} ORDER BY "id" COLLATE BINARY ASC`);
  const rows: JsonExportRow[] = [];
  let textBytes = 0;
  for (const raw of statement.iterate() as Iterable<Record<string, unknown>>) {
    throwIfAborted(signal);
    const row: JsonExportRow = {};
    for (const column of columns) {
      const value = raw[column];
      if (value === undefined) throw new ExportSnapshotError('invalid');
      if (typeof value === 'string') {
        const bytes = Buffer.byteLength(value, 'utf8');
        if (bytes > MAX_EXPORT_ARTIFACT_BYTES) throw new ExportSnapshotError('limit');
        textBytes += bytes;
        if (textBytes > MAX_EXPORT_ARTIFACT_BYTES) throw new ExportSnapshotError('limit');
      } else if (value !== null && typeof value !== 'number') {
        throw new ExportSnapshotError('invalid');
      }
      row[column] = value;
    }
    if (typeof row.id !== 'string') throw new ExportSnapshotError('invalid');
    rows.push(row);
  }
  return rows;
}

function readPragmaInt(db: Database.Database, pragma: string): number {
  const value = db.pragma(pragma, { simple: true });
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new ExportSnapshotError('invalid');
  }
  return value;
}

const CLEANUP_ATTEMPTS = 2;

function removeRequestDirectory(path: string): boolean {
  for (let attempt = 0; attempt < CLEANUP_ATTEMPTS; attempt += 1) {
    try {
      rmSync(path, { recursive: true, force: true });
    } catch {
      // bounded retry on the same request-owned directory only
    }
    if (!existsSync(path)) return true;
  }
  return false;
}

async function readBackup(signal: AbortSignal): Promise<BackupExportData> {
  throwIfAborted(signal);
  let source: Database.Database | null = null;
  let snapshotDb: Database.Database | null = null;
  let tempRoot: string | null = null;
  let result: BackupExportData | null = null;
  let failure: ExportSnapshotError | null = null;
  try {
    source = new Database(databasePath(), { readonly: true, fileMustExist: true });
    const pageCount = readPragmaInt(source, 'page_count');
    const pageSize = readPragmaInt(source, 'page_size');
    if (pageCount * pageSize > MAX_DB_SNAPSHOT_BYTES) throw new ExportSnapshotError('limit');
    throwIfAborted(signal);
    source.exec('BEGIN');
    try {
      validateSchema(source);
    } finally {
      try {
        source.exec('ROLLBACK');
      } catch {
        // closing the handle below releases the read transaction
      }
    }
    throwIfAborted(signal);

    tempRoot = mkdtempSync(join(tmpdir(), 'shixi-export-'));
    chmodSync(tempRoot, 0o700);
    const snapshotDir = join(tempRoot, 'snapshot');
    mkdirSync(snapshotDir, { mode: 0o700 });
    chmodSync(snapshotDir, 0o700);
    const snapshotPath = join(snapshotDir, 'shixi.sqlite');
    if (existsSync(snapshotPath)) throw new ExportSnapshotError('invalid');

    await source.backup(snapshotPath);
    throwIfAborted(signal);
    source.close();
    source = null;

    // Finalize our own snapshot copy as a single self-contained file (no WAL sidecars).
    const finalize = new Database(snapshotPath);
    try {
      const journalMode = finalize.pragma('journal_mode = DELETE', { simple: true });
      if (journalMode !== 'delete') throw new ExportSnapshotError('invalid');
    } finally {
      finalize.close();
    }
    if (existsSync(`${snapshotPath}-wal`) || existsSync(`${snapshotPath}-shm`)) {
      throw new ExportSnapshotError('invalid');
    }

    const snapshotStat = statSync(snapshotPath);
    if (!snapshotStat.isFile()) throw new ExportSnapshotError('invalid');
    if (snapshotStat.size > MAX_DB_SNAPSHOT_BYTES) throw new ExportSnapshotError('limit');

    snapshotDb = new Database(snapshotPath, { readonly: true, fileMustExist: true });
    let transactionOpen = true;
    try {
      snapshotDb.exec('BEGIN');
      throwIfAborted(signal);
      validateSchema(snapshotDb);
      const integrity = snapshotDb.pragma('integrity_check') as { integrity_check?: string }[];
      if (!Array.isArray(integrity) || integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') {
        throw new ExportSnapshotError('integrity');
      }
      const foreignKeys = snapshotDb.pragma('foreign_key_check') as unknown[];
      if (!Array.isArray(foreignKeys) || foreignKeys.length !== 0) {
        throw new ExportSnapshotError('integrity');
      }
      const sources = readJsonRows(snapshotDb, 'sources', SOURCE_COLUMNS, signal);
      const cards = readJsonRows(snapshotDb, 'cards', CARD_COLUMNS, signal);
      const reviews = readJsonRows(snapshotDb, 'reviews', REVIEW_COLUMNS, signal);
      snapshotDb.exec('ROLLBACK');
      transactionOpen = false;
      snapshotDb.close();
      snapshotDb = null;
      throwIfAborted(signal);
      const snapshot = readFileSync(snapshotPath);
      if (snapshot.byteLength !== snapshotStat.size || snapshot.byteLength > MAX_DB_SNAPSHOT_BYTES) {
        throw new ExportSnapshotError(snapshot.byteLength > MAX_DB_SNAPSHOT_BYTES ? 'limit' : 'invalid');
      }
      result = { kind: 'backup', snapshot, sources, cards, reviews };
    } finally {
      if (transactionOpen && snapshotDb) {
        try {
          snapshotDb.exec('ROLLBACK');
        } catch {
          // closing the handle below releases the transaction
        }
      }
      if (snapshotDb) {
        snapshotDb.close();
        snapshotDb = null;
      }
    }
  } catch (error) {
    failure = error instanceof ExportSnapshotError ? error : new ExportSnapshotError('invalid');
  } finally {
    if (source) {
      try {
        source.close();
      } catch {
        // ignore close failure during cleanup
      }
    }
    if (tempRoot !== null && !removeRequestDirectory(tempRoot)) {
      failure = new ExportSnapshotError('invalid');
    }
  }
  if (failure) throw failure;
  if (result === null) throw new ExportSnapshotError('invalid');
  return result;
}

const CSV_SEGMENT_ROWS = 256;

function csvPreflightSql(): string {
  return [
    'SELECT',
    'CASE WHEN typeof("id") = \'text\' THEN octet_length("id") ELSE -1 END AS id_bytes,',
    'CASE WHEN typeof("q") = \'text\' THEN octet_length("q") ELSE -1 END AS q_bytes,',
    'CASE WHEN typeof("one") = \'text\' THEN octet_length("one") ELSE -1 END AS one_bytes,',
    'CASE WHEN typeof("q") <> \'text\' THEN -1',
    'WHEN octet_length("q") > @max THEN -2',
    'ELSE octet_length("q") - octet_length(replace("q", \'"\', \'\')) END AS q_quotes,',
    'CASE WHEN typeof("one") <> \'text\' THEN -1',
    'WHEN octet_length("one") > @max THEN -2',
    'ELSE octet_length("one") - octet_length(replace("one", \'"\', \'\')) END AS one_quotes,',
    'CASE WHEN typeof("q") = \'text\' AND octet_length("q") <= @max AND trim("q", char(9) || char(10) || char(11) || char(12) || char(13) || \' \') = \'\' THEN 1 ELSE 0 END AS q_blank,',
    'CASE WHEN typeof("one") = \'text\' AND octet_length("one") <= @max AND trim("one", char(9) || char(10) || char(11) || char(12) || char(13) || \' \') = \'\' THEN 1 ELSE 0 END AS one_blank',
    'FROM "cards"',
    'WHERE "status" = \'adopted\' AND "deleted_at" IS NULL',
    'ORDER BY "id" COLLATE BINARY ASC',
  ].join(' ');
}

interface CsvPreflightRow {
  id_bytes: number;
  q_bytes: number;
  one_bytes: number;
  q_quotes: number;
  one_quotes: number;
  q_blank: number;
  one_blank: number;
}

export async function readCsv(
  signal: AbortSignal,
  maxArtifactBytes: number = MAX_EXPORT_ARTIFACT_BYTES,
): Promise<CsvExportData> {
  throwIfAborted(signal);
  if (!Number.isSafeInteger(maxArtifactBytes) || maxArtifactBytes <= 0) {
    throw new ExportSnapshotError('invalid');
  }
  let db: Database.Database | null = null;
  try {
    db = new Database(databasePath(), { readonly: true, fileMustExist: true });
    db.exec('BEGIN');
    let transactionOpen = true;
    try {
      validateSchema(db);
      throwIfAborted(signal);
      const preflight = db.prepare(csvPreflightSql());
      let totalBytes = CSV_DIRECTIVE_BYTES;
      for (const row of preflight.iterate({ max: maxArtifactBytes }) as Iterable<CsvPreflightRow>) {
        throwIfAborted(signal);
        if (row.id_bytes < 0 || row.q_bytes < 0 || row.one_bytes < 0) {
          throw new ExportSnapshotError('invalid');
        }
        if (row.q_blank === 1 || row.one_blank === 1) throw new ExportSnapshotError('invalid');
        if (row.id_bytes > maxArtifactBytes || row.q_bytes > maxArtifactBytes || row.one_bytes > maxArtifactBytes) {
          throw new ExportSnapshotError('limit');
        }
        if (row.q_quotes < 0 || row.one_quotes < 0) throw new ExportSnapshotError('limit');
        const rowBytes = 7 + row.q_bytes + row.q_quotes + row.one_bytes + row.one_quotes;
        if (rowBytes > maxArtifactBytes) throw new ExportSnapshotError('limit');
        totalBytes += rowBytes;
        if (totalBytes > maxArtifactBytes) throw new ExportSnapshotError('limit');
      }
      const statement = db.prepare(
        'SELECT "q", "one" FROM "cards" WHERE "status" = \'adopted\' AND "deleted_at" IS NULL ORDER BY "id" COLLATE BINARY ASC',
      );
      const segments: CsvExportRow[][] = [];
      let current: CsvExportRow[] = [];
      for (const raw of statement.iterate() as Iterable<Record<string, unknown>>) {
        throwIfAborted(signal);
        const q = raw.q;
        const one = raw.one;
        if (typeof q !== 'string' || typeof one !== 'string') {
          throw new ExportSnapshotError('invalid');
        }
        if (q.trim().length === 0 || one.trim().length === 0) throw new ExportSnapshotError('invalid');
        current.push({ q, one });
        if (current.length >= CSV_SEGMENT_ROWS) {
          segments.push(current);
          current = [];
        }
      }
      if (current.length > 0) segments.push(current);
      db.exec('ROLLBACK');
      transactionOpen = false;
      return { kind: 'csv', segments };
    } finally {
      if (transactionOpen && db) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // closing the handle releases the transaction
        }
      }
    }
  } catch (error) {
    if (error instanceof ExportSnapshotError) throw error;
    throw new ExportSnapshotError('invalid');
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // ignore close failure during cleanup
      }
    }
  }
}

/** IF-03: read-only, bounded export data for one request. */
export async function readExportData(kind: ExportKind, signal: AbortSignal): Promise<ExportData> {
  if (kind === 'backup') return readBackup(signal);
  if (kind === 'csv') return readCsv(signal);
  throw new ExportSnapshotError('invalid');
}
