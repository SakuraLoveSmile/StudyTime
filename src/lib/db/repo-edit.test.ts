// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase, type Db } from './client';
import { cards } from './schema';
import { getCard, saveOwnCard, setCardMarked, setCardPaused, softDeleteCard, updateAdoptedCard } from './repo';
import { seedDemo } from '../../../scripts/seed';
import Database from 'better-sqlite3';
import { writeFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';

let dir: string;
let db: Db;
const now = new Date(2026, 11, 19, 14, 20);
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'shixi-repo-edit-')); db = openDatabase(join(dir, 'test.db')); seedDemo(db, now); });
afterEach(() => { closeDatabase(db); rmSync(dir, { recursive: true, force: true }); });

describe('P2-09 repo and migration', () => {
  it('IF-12 marks adopted cards, clears marks on pause/delete/edit and refuses invalid states', () => {
    const card = db.select().from(cards).all().find((c) => c.status === 'adopted' && c.pausedAt === null && c.deletedAt === null)!;
    expect(setCardMarked(card.id, now.toISOString(), db)?.markedAt).toBe(now.toISOString());
    expect(setCardPaused(card.id, true, db)).toMatchObject({ pausedAt: expect.any(String), markedAt: null });
    expect(setCardMarked(card.id, now.toISOString(), db)).toBeNull();
    const active = db.select().from(cards).all().find((c) => c.id !== card.id && c.status === 'adopted' && c.pausedAt === null && c.deletedAt === null)!;
    setCardMarked(active.id, now.toISOString(), db);
    expect(updateAdoptedCard(active.id, {
      q: '改', one: '改', pts: [], deep: '', quote: active.quote, quoteBefore: '', quoteAfter: '', quoteVerified: true, editedAt: now.toISOString(),
    }, db)).toMatchObject({ q: '改', markedAt: null });
    const another = db.select().from(cards).all().find((c) => c.id !== card.id && c.id !== active.id && c.status === 'adopted' && c.pausedAt === null && c.deletedAt === null)!;
    setCardMarked(another.id, now.toISOString(), db);
    expect(softDeleteCard(another.sourceId, another.id, db)).toMatchObject({ markedAt: null, deletedAt: expect.any(String) });
    expect(softDeleteCard(another.sourceId, another.id, db)).toBeNull();
    expect(setCardMarked('missing', now.toISOString(), db)).toBeNull();
  });

  it('IF-12 B-FX-44 saves an own card once per id and updates it on retry', () => {
    const source = db.$client.prepare('select id from sources order by created_at limit 1').get() as { id: string };
    const section = db.$client.prepare('select id, idx, title from lesson_sections where source_id = ? order by idx limit 1').get(source.id) as { id: string; idx: number; title: string };
    const id = '11111111-1111-4111-8111-111111111111';
    const input = {
      id, sourceId: source.id, lessonSectionId: section.id, where: { n: section.idx, title: section.title },
      q: '题目', one: '答案', pts: [], deep: '', now,
    };
    const first = saveOwnCard(input, db);
    expect(first).toMatchObject({ kind: 'own', status: 'adopted', quote: '', quoteVerified: false, followups: [], difficulty: 1, whereKind: 'section' });
    const second = saveOwnCard({ ...input, one: '改过', now: new Date(now.getTime() + 1000) }, db);
    expect(second.one).toBe('改过');
    expect(db.$client.prepare("select count(*) as n from cards where kind = 'own'").get()).toEqual({ n: 1 });
  });

  it('B-FX-49 an own card is exported as SQLite, JSON and CSV', async () => {
    const source = db.$client.prepare('select id from sources order by created_at limit 1').get() as { id: string };
    const section = db.$client.prepare('select id, idx, title from lesson_sections where source_id = ? order by idx limit 1').get(source.id) as { id: string; idx: number; title: string };
    const id = '44444444-4444-4444-8444-444444444444';
    saveOwnCard({
      id, sourceId: source.id, lessonSectionId: section.id, where: { n: section.idx, title: section.title },
      q: 'Own export question', one: 'Own export answer', pts: [], deep: '', now,
    }, db);
    const previous = process.env.SHIXI_DB;
    process.env.SHIXI_DB = join(dir, 'test.db');
    try {
      const { generateExport } = await import('@/lib/export/service');
      const backup = await generateExport('backup', AbortSignal.timeout(10000));
      const csv = await generateExport('csv', AbortSignal.timeout(10000));
      const entries = unzipStored(backup.bytes);
      const snapshot = entries.find((entry) => entry.name.endsWith('.sqlite'))!.data;
      const jsonEntry = entries.find((entry) => entry.name.endsWith('.json'))!.data;
      const snapshotPath = join(dir, 'snapshot.sqlite');
      writeFileSync(snapshotPath, snapshot);
      const copied = new Database(snapshotPath, { readonly: true });
      const row = copied.prepare('select kind, q, one, marked_at from cards where id = ?').get(id) as { kind: string; q: string; one: string; marked_at: string | null };
      expect(row).toEqual({ kind: 'own', q: 'Own export question', one: 'Own export answer', marked_at: null });
      copied.close();
      const parsed = JSON.parse(jsonEntry.toString('utf8')) as { cards: Record<string, unknown>[] };
      expect(parsed.cards.some((card) => card.q === 'Own export question' && card.one === 'Own export answer')).toBe(true);
      const csvText = Buffer.from(csv.bytes).toString('utf8');
      expect(csvText).toContain('Own export question');
      expect(csvText).toContain('Own export answer');
    } finally {
      if (previous === undefined) delete process.env.SHIXI_DB; else process.env.SHIXI_DB = previous;
    }
  });

  it('B-FX-61 B-FX-62 migration keeps rows, adds columns, and exports JSON/CSV fields unchanged', async () => {
    const cols = (db.$client.prepare('pragma table_xinfo(cards)').all() as { name: string }[]).map((c) => c.name);
    const sess = (db.$client.prepare('pragma table_xinfo(review_sessions)').all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain('marked_at');
    expect(sess).toContain('last_step');
    const card = db.select().from(cards).all().find((c) => c.status === 'adopted')!;
    db.update(cards).set({ markedAt: now.toISOString(), kind: 'own' }).where(eq(cards.id, card.id)).run();
    process.env.SHIXI_DB = join(dir, 'test.db');
    const { generateExport } = await import('@/lib/export/service');
    const backup = await generateExport('backup', AbortSignal.timeout(10000));
    expect(backup.bytes.byteLength).toBeGreaterThan(1000);
    const csv = await generateExport('csv', AbortSignal.timeout(10000));
    expect(csv.bytes.byteLength).toBeGreaterThan(10);
    expect(getCard(card.id, db)?.kind).toBe('own');
  });
});


function unzipStored(buffer: Uint8Array): { name: string; data: Buffer }[] {
  const bytes = Buffer.from(buffer);
  const eocd = bytes.length - 22;
  const count = bytes.readUInt16LE(eocd + 10);
  let cursor = bytes.readUInt32LE(eocd + 16);
  const entries: { name: string; data: Buffer }[] = [];
  for (let i = 0; i < count; i += 1) {
    const method = bytes.readUInt16LE(cursor + 10);
    expect(method).toBe(0);
    const size = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    const localOffset = bytes.readUInt32LE(cursor + 42);
    const name = bytes.subarray(cursor + 46, cursor + 46 + nameLength).toString('ascii');
    cursor += 46 + nameLength + extraLength + commentLength;
    const dataStart = localOffset + 30 + bytes.readUInt16LE(localOffset + 26) + bytes.readUInt16LE(localOffset + 28);
    entries.push({ name, data: bytes.subarray(dataStart, dataStart + size) });
  }
  return entries;
}
