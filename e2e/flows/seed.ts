import fs from 'node:fs';
import path from 'node:path';
import { openDatabase, type Db } from '../../src/lib/db/client';
import { resetDemo, seedDemo } from '../../scripts/seed';

const LOCK_TIMEOUT_MS = 60_000;

export function e2eDbPath(): string {
  const value = process.env.SHIXI_DB?.trim();
  if (!value) throw new Error('e2e 需要 SHIXI_DB 指向临时数据库');
  const resolved = path.resolve(value);
  if (resolved === path.resolve('data/shixi.db')) {
    throw new Error('e2e 拒绝使用 data/shixi.db；请把 SHIXI_DB 指向临时目录');
  }
  return resolved;
}

let lockFd: number | null = null;

export async function acquireSeedLock(): Promise<void> {
  const lockFile = `${e2eDbPath()}.seedlock`;
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  for (;;) {
    try {
      lockFd = fs.openSync(lockFile, 'wx');
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (Date.now() > deadline) throw new Error('等待 e2e 种子锁超时');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

export function releaseSeedLock(): void {
  if (lockFd === null) return;
  fs.closeSync(lockFd);
  lockFd = null;
  try { fs.unlinkSync(`${e2eDbPath()}.seedlock`); } catch { /* already gone */ }
}

export function seedE2E(now = new Date()): void {
  const db = openDatabase(e2eDbPath());
  try {
    resetDemo(db);
    seedDemo(db, now);
  } finally {
    db.$client.close();
  }
}

export function resetE2E(): void {
  const db = openDatabase(e2eDbPath());
  try {
    resetDemo(db);
  } finally {
    db.$client.close();
  }
}

export function withE2EDb<T>(fn: (db: Db) => T): T {
  const db = openDatabase(e2eDbPath());
  try {
    return fn(db);
  } finally {
    db.$client.close();
  }
}