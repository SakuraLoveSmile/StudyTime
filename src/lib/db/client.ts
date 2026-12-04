import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema';

export const DEFAULT_DB_PATH = 'data/shixi.db';

function createDb(sqlite: Database.Database) {
  return drizzle(sqlite, { schema });
}

export type Db = ReturnType<typeof createDb>;

let current: { path: string; db: Db } | null = null;

/** SHIXI_DB 指定的数据库文件，默认 data/shixi.db。 */
export function databasePath(): string {
  return process.env.SHIXI_DB?.trim() || DEFAULT_DB_PATH;
}

/** 迁移目录：仓库根目录下的 drizzle/。 */
export function migrationsFolder(): string {
  return join(process.cwd(), 'drizzle');
}

export function nowIso(now = new Date()): string {
  return now.toISOString();
}

/** 打开数据库：建目录、开 WAL 与外键、按 drizzle/ 的迁移补齐表结构。 */
export function openDatabase(path: string = databasePath()): Db {
  mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  const db = createDb(sqlite);
  migrate(db, { migrationsFolder: migrationsFolder() });
  return db;
}

/** 进程内共享的数据库连接，第一次用到时才打开。 */
export function getDb(): Db {
  const path = databasePath();
  if (current?.path !== path) {
    current?.db.$client.close();
    current = { path, db: openDatabase(path) };
  }
  return current.db;
}

export function closeDatabase(db: Db): void {
  if (current?.db === db) current = null;
  db.$client.close();
}