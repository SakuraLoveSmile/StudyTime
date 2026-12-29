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
import { CARD_FIELDS } from '@/lib/export/format';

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

  it('B-FX-61 B-FX-62 migration keeps rows, adds columns, and exports waiting and own card fields unchanged', async () => {
    const cols = (db.$client.prepare('pragma table_xinfo(cards)').all() as { name: string }[]).map((c) => c.name);
    const sess = (db.$client.prepare('pragma table_xinfo(review_sessions)').all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain('marked_at');
    expect(sess).toContain('last_step');
    const waiting = db.select().from(cards).all().find((c) => c.status === 'adopted' && c.pausedAt === null && c.deletedAt === null && c.kind !== 'own')!;
    const markedAt = now.toISOString();
    setCardMarked(waiting.id, markedAt, db);
    const source = db.$client.prepare('select id from sources order by created_at limit 1').get() as { id: string };
    const section = db.$client.prepare('select id, idx, title from lesson_sections where source_id = ? order by idx limit 1').get(source.id) as { id: string; idx: number; title: string };
    const ownId = '55555555-5555-4555-8555-555555555555';
    saveOwnCard({
      id: ownId, sourceId: source.id, lessonSectionId: section.id, where: { n: section.idx, title: section.title },
      q: 'Own export question', one: 'Own export answer', pts: [], deep: '', now,
    }, db);
    const lastStep = JSON.stringify({ kind: 'marked', id: 'step-1', cardId: waiting.id, markedAt });
    db.$client.prepare('insert into review_sessions (browser_digest, session_id, day, queue, cursor, revision, first_ratings, last_step) values (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('a'.repeat(64), 'sess-1', '2026-12-19', '[]', 0, 0, '[]', lastStep);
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
      const snapCards = (copied.prepare('pragma table_xinfo(cards)').all() as { name: string }[]).map((c) => c.name);
      const snapSessions = (copied.prepare('pragma table_xinfo(review_sessions)').all() as { name: string }[]).map((c) => c.name);
      expect(snapCards).toContain('marked_at');
      expect(snapSessions).toContain('last_step');
      expect(copied.prepare('select marked_at from cards where id = ?').get(waiting.id)).toEqual({ marked_at: markedAt });
      expect(copied.prepare('select last_step from review_sessions where browser_digest = ?').get('a'.repeat(64))).toEqual({ last_step: lastStep });
      const ownRow = copied.prepare('select kind, q, one, quote, marked_at from cards where id = ?').get(ownId) as { kind: string; q: string; one: string; quote: string; marked_at: string | null };
      expect(ownRow).toEqual({ kind: 'own', q: 'Own export question', one: 'Own export answer', quote: '', marked_at: null });
      copied.close();

      const parsed = JSON.parse(jsonEntry.toString('utf8')) as { cards: Record<string, unknown>[] };
      const jsonWaiting = parsed.cards.find((card) => card.id === waiting.id)!;
      expect(Object.keys(jsonWaiting)).toEqual([...CARD_FIELDS]);
      expect(jsonWaiting).toMatchObject({ id: waiting.id, q: waiting.q, one: waiting.one, status: 'adopted', paused_at: null, deleted_at: null });
      expect(jsonWaiting).not.toHaveProperty('marked_at');
      const jsonOwn = parsed.cards.find((card) => card.id === ownId)!;
      expect(Object.keys(jsonOwn)).toEqual([...CARD_FIELDS]);
      expect(jsonOwn).toMatchObject({ id: ownId, kind: 'own', q: 'Own export question', one: 'Own export answer', quote: '', paused_at: null, deleted_at: null });
      expect(jsonOwn).not.toHaveProperty('marked_at');
      expect(parsed).not.toHaveProperty('review_sessions');

      const csvText = Buffer.from(csv.bytes).toString('utf8');
      expect(csvText.startsWith('#separator:Comma\r\n#html:false\r\n#columns:Front,Back\r\n')).toBe(true);
      expect(csvText).toContain('Own export question');
      expect(csvText).toContain('Own export answer');
      expect(csvText).toContain(waiting.q);
      expect(csvText).toContain(waiting.one);
      expect(csvText).not.toContain('marked_at');
      expect(csvText).not.toContain('last_step');
      expect(getCard(waiting.id, db)?.markedAt).toBe(markedAt);
    } finally {
      if (previous === undefined) delete process.env.SHIXI_DB; else process.env.SHIXI_DB = previous;
    }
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
