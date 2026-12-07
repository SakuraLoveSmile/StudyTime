// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/lib/db/client';
import { sources } from '@/lib/db/schema';
import { seedEmptyDatabase } from '../../../scripts/seed';
import { getDue } from './live';

let dir: string | null = null;
let db: Db | null = null;

afterEach(() => {
  db?.$client.close();
  db = null;
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = null;
});

describe('startup cleanup', () => {
  it('marks running sources as failed on the first live database access', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-startup-'));
    db = openDatabase(path.join(dir, 'demo.db'));
    const now = new Date(2026, 11, 5, 9);
    seedEmptyDatabase(db, now);
    const source = db.select().from(sources).all()[0]!;
    db.update(sources).set({ status: 'running' }).where(eq(sources.id, source.id)).run();

    expect(getDue(now, db)).toBe(23);
    expect(db.select().from(sources).where(eq(sources.id, source.id)).get()!.status).toBe('failed');
  });
});