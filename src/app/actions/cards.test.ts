// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, closeDatabase } from '@/lib/db/client';
import { createOwnCard, handleCard, saveCardEdit } from './cards';
import { markReviewSession, undoReviewSession } from './review';
import { seedDemo } from '../../../scripts/seed';
import { getReviewQueue } from '@/lib/view/live';

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({ get: () => null }),
}));

let dir: string;
let prevDb: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shixi-actions-edit-'));
  prevDb = process.env.SHIXI_DB;
  process.env.SHIXI_DB = join(dir, 'test.db');
  const db = openDatabase(process.env.SHIXI_DB);
  seedDemo(db, new Date());
  closeDatabase(db);
});
afterEach(() => {
  if (prevDb === undefined) delete process.env.SHIXI_DB; else process.env.SHIXI_DB = prevDb;
  rmSync(dir, { recursive: true, force: true });
});

describe('P2-09 actions contract', () => {
  it('IF-16 mark and undo actions require the review browser cookie', async () => {
    await expect(markReviewSession({ sessionId: 's', revision: 0, cardId: 'c' })).rejects.toThrow('missing review browser');
    await expect(undoReviewSession({ id: 'id', day: '2026-12-19' })).rejects.toThrow('missing review browser');
  });

  it('IF-16 undo action rejects malformed targets before touching storage', async () => {
    await expect(undoReviewSession({ id: '', day: 'bad' })).rejects.toThrow('missing review browser');
  });

  it('IF-17 rejects invalid handle arguments without writing', async () => {
    const db = openDatabase(process.env.SHIXI_DB!);
    const card = getReviewQueue(new Date(), db).queue[0]!;
    db.$client.prepare('update cards set marked_at = ? where id = ?').run(new Date().toISOString(), card.id);
    const before = db.$client.prepare('select marked_at, paused_at, deleted_at from cards where id = ?').get(card.id);
    closeDatabase(db);
    expect(await handleCard(card.id, 'bogus' as never)).toEqual({ ok: false });
    expect(await handleCard('', 'paused')).toEqual({ ok: false });
    expect(await handleCard('   ', 'deleted')).toEqual({ ok: false });
    expect(await handleCard(undefined as never, 'paused')).toEqual({ ok: false });
    const after = openDatabase(process.env.SHIXI_DB!).$client.prepare('select marked_at, paused_at, deleted_at from cards where id = ?').get(card.id);
    expect(after).toEqual(before);
  });

  it('IF-17 handleCard returns ok/gone shapes and write/edit failures as SaveFailure', async () => {
    const db = openDatabase(process.env.SHIXI_DB!);
    const card = getReviewQueue(new Date(), db).queue[0]!;
    db.$client.prepare('update cards set marked_at = ? where id = ?').run(new Date().toISOString(), card.id);
    closeDatabase(db);
    const back = await handleCard(card.id, 'back');
    expect(back).toMatchObject({ ok: true, outcome: 'done' });
    const again = await handleCard(card.id, 'paused');
    expect(again).toMatchObject({ ok: true, outcome: 'gone' });
    const edit = await saveCardEdit('does-not-exist', { q: 'q', one: 'a', ptsText: '', deep: '', quote: 'q' });
    expect(edit).toEqual({ ok: false, gone: 'card' });
    const source = openDatabase(process.env.SHIXI_DB!).$client.prepare('select id from sources limit 1').get() as { id: string };
    const ownBad = await createOwnCard({
      id: crypto.randomUUID(), sourceId: source.id, sectionId: 'missing',
      values: { q: 'q', one: 'a', ptsText: '', deep: '', quote: '' },
    });
    expect(ownBad).toEqual({ ok: false, gone: 'section' });
    const ownMissing = await createOwnCard({
      id: crypto.randomUUID(), sourceId: 'missing', sectionId: 'missing',
      values: { q: 'q', one: 'a', ptsText: '', deep: '', quote: '' },
    });
    expect(ownMissing).toEqual({ ok: false, gone: 'source' });
  });
});
