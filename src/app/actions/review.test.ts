// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { closeDatabase, getDb, openDatabase } from '@/lib/db/client';
import { cards, reviews } from '@/lib/db/schema';
import { insertDrafts } from '@/lib/db/repo';
import { rate } from '@/app/actions/review';
import { seedEmptyDatabase } from '../../../scripts/seed';

let dir: string | null = null;
let previous: string | undefined;

afterEach(() => {
  try { closeDatabase(getDb()); } catch { /* already closed */ }
  if (previous === undefined) delete process.env.SHIXI_DB;
  else process.env.SHIXI_DB = previous;
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = null;
});

describe('SPEC B-19 review action', () => {
  it('persists the card schedule and a review log in one transaction', async () => {
    previous = process.env.SHIXI_DB;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-action-'));
    const file = path.join(dir, 'demo.db');
    const seedDb = openDatabase(file);
    seedEmptyDatabase(seedDb, new Date());
    const target = seedDb.select().from(cards).where(eq(cards.status, 'adopted')).all()
      .find((card) => card.state === 2)!;
    const beforeReviews = seedDb.select().from(reviews).all().length;
    seedDb.$client.close();
    process.env.SHIXI_DB = file;

    const result = await rate(target.id, 3);
    const db = getDb();
    const after = db.select().from(cards).where(eq(cards.id, target.id)).get()!;
    expect(after.reps).toBe((target.reps ?? 0) + 1);
    expect(new Date(after.due!).getTime()).toBeGreaterThan(new Date(target.due!).getTime());
    expect(db.select().from(reviews).all()).toHaveLength(beforeReviews + 1);
    const log = db.select().from(reviews).all().at(-1)!;
    expect(log).toMatchObject({ cardId: target.id, rating: 3 });
    expect(result.dueTomorrow).toBe(18);
  });

  it('rejects ratings for cards that are not adopted', async () => {
    previous = process.env.SHIXI_DB;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-action-'));
    const file = path.join(dir, 'demo.db');
    const seedDb = openDatabase(file);
    seedEmptyDatabase(seedDb, new Date());
    const sourceId = seedDb.select().from(cards).all()[0]!.sourceId;
    const draft = insertDrafts(sourceId, [{
      q: 'pending card', one: 'answer', pts: [], deep: '', followups: [], difficulty: 1, kind: 'qa',
      quote: 'quote', quoteVerified: true, where: { kind: 'section', n: 1, title: 'Basics' },
    }], seedDb)[0]!;
    seedDb.$client.close();
    process.env.SHIXI_DB = file;

    await expect(rate(draft.id, 3)).rejects.toThrow('not adopted');
  });
});