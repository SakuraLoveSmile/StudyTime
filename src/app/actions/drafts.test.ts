// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { closeDatabase, getDb, openDatabase } from '@/lib/db/client';
import { cards, sources } from '@/lib/db/schema';
import { createSource, getSource, insertDrafts, startRun } from '@/lib/db/repo';
import { getImportView } from '@/lib/view/live-import';
import { FakeModelClient } from '@/lib/distill/client';
import { executePipeline } from '@/lib/distill/pipeline';
import { adoptDrafts, saveDraft, validateDraftQuote } from './drafts';

const text = 'TCP establishes a connection with a three-way handshake. HTTP caching splits into strong and negotiated cache.\n\n'
  + 'More study notes. '.repeat(30);
let dir: string | null = null;
let previous: string | undefined;

afterEach(() => {
  try { closeDatabase(getDb()); } catch { /* closed */ }
  if (previous === undefined) delete process.env.SHIXI_DB;
  else process.env.SHIXI_DB = previous;
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = null;
});

async function reviewSource() {
  previous = process.env.SHIXI_DB;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-adopt-'));
  const file = path.join(dir, 'test.db');
  const seed = openDatabase(file);
  const row = createSource({
    deckId: null, kind: 'text', title: 'source', status: 'running',
    options: { deck: 'auto', kind: 'auto', size: 'standard' },
  }, seed);
  const run = startRun(row.id, seed);
  await executePipeline(row.id, run.id, {
    mode: 'text', text, kind: 'auto', size: 'standard',
  }, {
    db: seed,
    client: new FakeModelClient({ fixtureDir: 'test/fixtures/model', classifyFixture: 'classify-article', distillFixture: 'distill-article' }),
  });
  seed.$client.close();
  process.env.SHIXI_DB = file;
  return row.id;
}

describe('SPEC B-09/B-24 draft adoption', () => {
  it('adopts checked drafts, discards the rest and is idempotent', async () => {
    const sourceId = await reviewSource();
    const db = getDb();
    const pending = db.select().from(cards)
      .where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).all();
    expect(pending.length).toBeGreaterThanOrEqual(2);
    const result = await adoptDrafts(sourceId, pending.slice(0, 2).map((card) => card.id), pending.map((card) => card.id));
    expect(result).toEqual({ href: `/lesson/${sourceId}` });
    expect(getSource(sourceId, db)?.status).toBe('ready');

    const after = db.select().from(cards).where(eq(cards.sourceId, sourceId)).all();
    expect(after.filter((card) => card.status === 'adopted')).toHaveLength(2);
    expect(after.filter((card) => card.status === 'discarded').length).toBe(pending.length - 2);
    const adopted = after.find((card) => card.status === 'adopted')!;
    expect(adopted).toMatchObject({ state: 0, learningSteps: 0, reps: 0 });
    expect(adopted.due).toBeTruthy();

    const again = await adoptDrafts(sourceId, [], []);
    expect(again.href).toBe(`/lesson/${sourceId}`);
    expect(db.select().from(cards).where(eq(cards.status, 'adopted')).all()).toHaveLength(2);
  });

  it('only handles the drafts the page listed, leaving drafts that arrived later pending', async () => {
    const sourceId = await reviewSource();
    const db = getDb();
    const pending = db.select().from(cards)
      .where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).all();
    const listedIds = pending.map((card) => card.id);
    const checkedIds = [pending[0]!.id];
    const later = insertDrafts(sourceId, [{
      q: 'later draft', one: 'later answer', pts: ['one'], deep: 'detail',
      followups: [], difficulty: 1, kind: 'qa', quote: 'not in source', quoteVerified: false,
      where: { kind: 'section', n: 1, title: 'later' },
    }], db)[0]!;

    await adoptDrafts(sourceId, checkedIds, listedIds);
    const after = db.select().from(cards).where(eq(cards.sourceId, sourceId)).all();
    expect(after.find((card) => card.id === pending[0]!.id)?.status).toBe('adopted');
    expect(after.filter((card) => card.status === 'discarded').map((card) => card.id).sort())
      .toEqual(pending.slice(1).map((card) => card.id).sort());
    expect(after.find((card) => card.id === later.id)?.status).toBe('pending');
    expect(getSource(sourceId, db)?.status).toBe('review');

    await adoptDrafts(sourceId, [later.id], []);
    expect(db.select().from(cards).where(eq(cards.id, later.id)).get()?.status).toBe('pending');
    expect(getSource(sourceId, db)?.status).toBe('review');

    await adoptDrafts(sourceId, [later.id], [later.id]);
    expect(getSource(sourceId, db)?.status).toBe('ready');
    expect(db.select().from(cards).where(eq(cards.id, later.id)).get()?.status).toBe('adopted');
  });

  it('ignores unknown ids and adopts nothing when no draft is checked', async () => {
    const sourceId = await reviewSource();
    const db = getDb();
    await adoptDrafts(sourceId, ['missing-card'], db.select().from(cards).where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).all().map((card) => card.id));
    expect(db.select().from(cards).where(eq(cards.status, 'pending')).all()).toHaveLength(0);
    expect(db.select().from(cards).where(eq(cards.status, 'adopted')).all()).toHaveLength(0);
    expect(db.select().from(sources).where(eq(sources.id, sourceId)).get()!.status).toBe('ready');
  });
});
describe('P1-01 draft editing', () => {
  it('saves only the selected pending draft and records edited_at', async () => {
    const sourceId = await reviewSource();
    const db = getDb();
    const pending = db.select().from(cards)
      .where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).all();
    const target = pending[0]!;
    const other = pending[1]!;
    expect(await validateDraftQuote(sourceId, target.quote)).toBe(true);
    const updated = await saveDraft(sourceId, target.id, {
      q: 'edited question\ncontinued',
      one: 'edited answer',
      ptsText: 'alpha\n\nbeta',
      deep: 'edited deep',
      quote: target.quote,
    });
    expect(updated).toMatchObject({
      id: target.id, q: 'edited question continued', a: 'edited answer', one: 'edited answer', pts: ['alpha', 'beta'], deep: 'edited deep', verified: true,
    });
    const stored = db.select().from(cards).where(eq(cards.id, target.id)).get()!;
    expect(stored.editedAt).toBeTruthy();
    expect(stored.status).toBe('pending');
    expect(db.select().from(cards).where(eq(cards.id, other.id)).get()!.q).toBe(other.q);
    const view = getImportView(sourceId);
    expect(view.drafts?.rows.find((row) => row.id === target.id)?.q).toBe('edited question continued');
  });

  it('stores an unverified quote and sorts the edited draft first', async () => {
    const sourceId = await reviewSource();
    const db = getDb();
    const target = db.select().from(cards)
      .where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).all()[0]!;
    const updated = await saveDraft(sourceId, target.id, {
      q: 'question', one: 'answer', ptsText: 'alpha\nbeta', deep: '', quote: 'missing quote not in source',
    });
    expect(updated.verified).toBe(false);
    const view = getImportView(sourceId);
    expect(view.drafts?.rows[0]).toMatchObject({ id: target.id, verified: false });
  });

  it('rejects invalid input and adopted cards', async () => {
    const sourceId = await reviewSource();
    const db = getDb();
    const pending = db.select().from(cards)
      .where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).all();
    const target = pending[0]!;
    await expect(saveDraft(sourceId, target.id, {
      q: ' ', one: 'answer', ptsText: '', deep: '', quote: target.quote,
    })).rejects.toThrow('invalid draft');
    await expect(saveDraft(sourceId, target.id, {
      q: 'question', one: 'answer', ptsText: '', deep: '', quote: 'x'.repeat(301),
    })).rejects.toThrow('invalid draft');
    await adoptDrafts(sourceId, [target.id], pending.map((card) => card.id));
    await expect(saveDraft(sourceId, target.id, {
      q: 'question', one: 'answer', ptsText: '', deep: '', quote: target.quote,
    })).rejects.toThrow('pending draft not found');
  });
});
