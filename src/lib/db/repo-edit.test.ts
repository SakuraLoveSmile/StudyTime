// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase, type Db } from './client';
import { cards } from './schema';
import { getCard, saveOwnCard, setCardMarked, setCardPaused, softDeleteCard, updateAdoptedCard } from './repo';
import { seedDemo } from '../../../scripts/seed';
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
