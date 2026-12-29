// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, closeDatabase, getDb } from '@/lib/db/client';
import { createOwnCard, handleCard, saveCardEdit } from './cards';
import { markReviewSession, undoReviewSession } from './review';
import { seedDemo } from '../../../scripts/seed';
import { getReviewQueue } from '@/lib/view/live';
import { REVIEW_BROWSER_COOKIE, reviewBrowserDigest } from '@/lib/srs/review-browser';
import { openReviewSession } from '@/lib/srs/review-resume';

const COOKIE = 'c9cb5466-8489-43b0-a88d-dcffce9fddcf';
const jar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => name === REVIEW_BROWSER_COOKIE && jar.token ? { value: jar.token } : undefined,
  }),
  headers: async () => new Headers(),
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
  jar.token = undefined;
});
afterEach(() => {
  try { closeDatabase(getDb()); } catch { /* already closed */ }
  if (prevDb === undefined) delete process.env.SHIXI_DB; else process.env.SHIXI_DB = prevDb;
  rmSync(dir, { recursive: true, force: true });
});

function withDb<T>(fn: (db: ReturnType<typeof openDatabase>) => T): T {
  const db = openDatabase(process.env.SHIXI_DB!);
  try { return fn(db); } finally { closeDatabase(db); }
}
function counts() {
  return withDb((db) => ({
    cards: (db.$client.prepare('select count(*) as n from cards').get() as { n: number }).n,
    reviews: (db.$client.prepare('select count(*) as n from reviews').get() as { n: number }).n,
    sessions: (db.$client.prepare('select count(*) as n from review_sessions').get() as { n: number }).n,
  }));
}
function cardRow(id: string) {
  return withDb((db) => db.$client.prepare('select q, one, quote, marked_at, paused_at, deleted_at from cards where id = ?').get(id));
}
const validStep = { sessionId: 'session', revision: 0, cardId: 'card' };
const validTarget = { id: 'step-id', day: '2026-12-19' };

describe('P2-09 actions contract', () => {
  it('IF-16 mark and undo actions require the review browser cookie', async () => {
    await expect(markReviewSession(validStep)).rejects.toThrow('missing review browser');
    await expect(undoReviewSession(validTarget)).rejects.toThrow('missing review browser');
    await expect(markReviewSession(undefined as never)).rejects.toThrow('missing review browser');
    await expect(undoReviewSession({ id: '', day: 'bad' })).rejects.toThrow('missing review browser');
  });

  it('IF-16 markReviewSession validates step arguments and rejects underlying throws without writing', async () => {
    jar.token = COOKIE;
    const before = counts();
    const invalidSteps: unknown[] = [
      undefined, null, {}, { sessionId: 's', revision: 0 }, { cardId: 'c', revision: 0 },
      { sessionId: '', revision: 0, cardId: 'c' },
      { sessionId: '   ', revision: 0, cardId: 'c' },
      { sessionId: 's', revision: 0, cardId: '' },
      { sessionId: 's', revision: 0, cardId: '   ' },
      { sessionId: 1, revision: 0, cardId: 'c' },
      { sessionId: 's', revision: 0, cardId: 2 },
      { sessionId: 's', revision: -1, cardId: 'c' },
      { sessionId: 's', revision: 1.5, cardId: 'c' },
      { sessionId: 's', revision: '0', cardId: 'c' },
    ];
    for (const step of invalidSteps) {
      await expect(markReviewSession(step as never)).rejects.toThrow('invalid review step');
    }
    expect(counts()).toEqual(before);

    // valid shape reaches the storage layer; an underlying failure is not swallowed
    withDb((db) => db.$client.exec('drop table review_sessions'));
    await expect(markReviewSession(validStep)).rejects.toThrow(/no such table: review_sessions/i);
  });

  it('IF-16 undoReviewSession validates targets and forwards valid fields without writing on invalid input', async () => {
    jar.token = COOKIE;
    const before = counts();
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const invalidTargets: unknown[] = [
      undefined, null, {}, { id: 'id' }, { day: todayKey },
      { id: '', day: todayKey },
      { id: '   ', day: todayKey },
      { id: 1, day: todayKey },
      { id: 'id', day: '' },
      { id: 'id', day: '2026-2-3' },
      { id: 'id', day: '2026-12-9' },
      { id: 'id', day: '2026-02-30' },
      { id: 'id', day: '2026-13-01' },
      { id: 'id', day: 'today' },
      { id: 'id', day: 20261219 },
    ];
    for (const target of invalidTargets) {
      await expect(undoReviewSession(target as never)).rejects.toThrow('invalid undo target');
    }
    expect(counts()).toEqual(before);

    // valid step flows through mark and undo with both fields forwarded unchanged
    const digest = reviewBrowserDigest(COOKIE)!;
    const initial = openReviewSession(digest);
    if (initial.phase !== 'active') throw new Error('missing queue');
    const marked = await markReviewSession(initial.step);
    expect(marked.last).toMatchObject({ kind: 'marked', cardId: initial.card.id });
    if (!marked.last) throw new Error('missing last step');
    const undone = await undoReviewSession({ id: marked.last.id, day: marked.last.day });
    expect(undone.outcome).toBe('undone');

    // a malformed target never reads the row and an underlying failure is not swallowed
    withDb((db) => db.$client.exec('drop table review_sessions'));
    const future = new Date();
    future.setDate(future.getDate() + 1);
    const futureKey = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-${String(future.getDate()).padStart(2, '0')}`;
    await expect(undoReviewSession({ id: 'id', day: futureKey })).rejects.toThrow(/no such table: review_sessions/i);
  });

  it('IF-17 handleCard rejects invalid arguments and maps generic thrown errors without writing', async () => {
    const card = withDb((db) => {
      const first = getReviewQueue(new Date(), db).queue[0]!;
      db.$client.prepare('update cards set marked_at = ? where id = ?').run(new Date().toISOString(), first.id);
      return first;
    });
    const before = cardRow(card.id);
    const invalidArgs: [unknown, unknown][] = [
      [card.id, 'bogus'], ['', 'paused'], ['   ', 'deleted'], [undefined, 'paused'],
      [null, 'back'], [1, 'paused'], [card.id, ''], [card.id, undefined], [card.id, 1],
    ];
    for (const [id, how] of invalidArgs) {
      expect(await handleCard(id as never, how as never)).toEqual({ ok: false });
    }
    expect(cardRow(card.id)).toEqual(before);

    // a generic exception from the storage layer also becomes { ok: false } with no gone
    withDb((db) => db.$client.exec("create trigger fail_update before update on cards begin select raise(abort, 'boom'); end;"));
    try {
      expect(await handleCard(card.id, 'paused')).toEqual({ ok: false });
      expect(cardRow(card.id)).toEqual(before);
    } finally {
      withDb((db) => db.$client.exec('drop trigger fail_update'));
    }
  });

  it('IF-17 saveCardEdit rejects invalid arguments, maps GoneError and generic errors without writing', async () => {
    const card = withDb((db) => {
      const first = getReviewQueue(new Date(), db).queue[0]!;
      db.$client.prepare('update cards set marked_at = ? where id = ?').run(new Date().toISOString(), first.id);
      return first;
    });
    const before = cardRow(card.id);
    const valid = { q: 'edited question', one: 'edited answer', ptsText: '', deep: '', quote: card.quote.text };
    expect(await saveCardEdit('', valid)).toEqual({ ok: false });
    expect(await saveCardEdit('   ', valid)).toEqual({ ok: false });
    expect(await saveCardEdit(undefined as never, valid)).toEqual({ ok: false });
    const invalidValues: unknown[] = [
      undefined, null, 'x', {}, { q: 'q', one: 'a', ptsText: '', deep: '' },
      { q: 1, one: 'a', ptsText: '', deep: '', quote: 'q' },
      { q: 'q', one: null, ptsText: '', deep: '', quote: 'q' },
      { q: '', one: 'a', ptsText: '', deep: '', quote: 'q' },
      { q: '   ', one: 'a', ptsText: '', deep: '', quote: 'q' },
      { q: 'q', one: '', ptsText: '', deep: '', quote: 'q' },
      { q: 'q', one: '   ', ptsText: '', deep: '', quote: 'q' },
      { q: 'q', one: 'a', ptsText: '', deep: '', quote: '' },
    ];
    for (const values of invalidValues) {
      expect(await saveCardEdit(card.id, values as never)).toEqual({ ok: false });
    }
    expect(cardRow(card.id)).toEqual(before);

    expect(await saveCardEdit('does-not-exist', valid)).toEqual({ ok: false, gone: 'card' });
    withDb((db) => db.$client.prepare('update cards set deleted_at = ? where id = ?').run(new Date().toISOString(), card.id));
    expect(await saveCardEdit(card.id, valid)).toEqual({ ok: false, gone: 'card' });

    const live = withDb((db) => {
      const other = getReviewQueue(new Date(), db).queue[1]!;
      db.$client.prepare('update cards set marked_at = ? where id = ?').run(new Date().toISOString(), other.id);
      return other;
    });
    const liveBefore = cardRow(live.id);
    withDb((db) => db.$client.exec("create trigger fail_update before update on cards begin select raise(abort, 'boom'); end;"));
    try {
      expect(await saveCardEdit(live.id, { ...valid, quote: live.quote.text })).toEqual({ ok: false });
      expect(cardRow(live.id)).toEqual(liveBefore);
    } finally {
      withDb((db) => db.$client.exec('drop trigger fail_update'));
    }
  });

  it('IF-17 createOwnCard rejects invalid input, occupied ids and generic errors without writing', async () => {
    const setup = withDb((db) => {
      const source = db.$client.prepare('select id from sources order by created_at limit 1').get() as { id: string };
      const section = db.$client.prepare('select id from lesson_sections where source_id = ? order by idx limit 1').get(source.id) as { id: string };
      const existing = getReviewQueue(new Date(), db).queue[0]!;
      return { sourceId: source.id, sectionId: section.id, existingId: existing.id, existing };
    });
    const beforeCounts = counts();
    const validValues = { q: 'own question', one: 'own answer', ptsText: '', deep: '', quote: '' };
    const validInput = { id: crypto.randomUUID(), sourceId: setup.sourceId, sectionId: setup.sectionId, values: validValues };
    const invalidInputs: unknown[] = [
      undefined, null, [], 'x',
      { ...validInput, id: undefined }, { ...validInput, id: '' }, { ...validInput, id: 'not-a-uuid' },
      { ...validInput, sourceId: '' }, { ...validInput, sourceId: '   ' }, { ...validInput, sectionId: '' },
      { ...validInput, sourceId: 1 }, { ...validInput, sectionId: 1 },
      { ...validInput, values: undefined }, { ...validInput, values: {} },
      { ...validInput, values: { q: '', one: 'a', ptsText: '', deep: '', quote: '' } },
      { ...validInput, values: { q: 'q', one: '   ', ptsText: '', deep: '', quote: '' } },
      { ...validInput, values: { q: 'q', one: 'a', ptsText: 1, deep: '', quote: '' } },
    ];
    for (const input of invalidInputs) {
      expect(await createOwnCard(input as never)).toEqual({ ok: false });
    }
    // occupied id of a non-own card is rejected and the card is not changed
    const existingBefore = cardRow(setup.existingId);
    expect(await createOwnCard({ ...validInput, id: setup.existingId })).toEqual({ ok: false });
    expect(cardRow(setup.existingId)).toEqual(existingBefore);
    expect(counts()).toEqual(beforeCounts);

    expect(await createOwnCard({ ...validInput, id: crypto.randomUUID(), sourceId: 'missing' })).toEqual({ ok: false, gone: 'source' });
    expect(await createOwnCard({ ...validInput, id: crypto.randomUUID(), sectionId: 'missing' })).toEqual({ ok: false, gone: 'section' });

    withDb((db) => db.$client.exec("create trigger fail_insert before insert on cards begin select raise(abort, 'boom'); end;"));
    try {
      expect(await createOwnCard({ ...validInput, id: crypto.randomUUID() })).toEqual({ ok: false });
      expect(counts()).toEqual(beforeCounts);
    } finally {
      withDb((db) => db.$client.exec('drop trigger fail_insert'));
    }
  });
});
