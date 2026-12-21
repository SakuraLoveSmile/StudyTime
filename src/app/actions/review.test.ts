// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closeDatabase, getDb, openDatabase } from '@/lib/db/client';
import { insertDrafts } from '@/lib/db/repo';
import { cards, reviews } from '@/lib/db/schema';
import { bootstrapReviewSession, rateReviewSession, reconcileReviewSession } from '@/app/actions/review';
import { REVIEW_BROWSER_COOKIE, reviewBrowserDigest } from '@/lib/srs/review-browser';
import { openReviewSession } from '@/lib/srs/review-resume';
import { seedEmptyDatabase } from '../../../scripts/seed';

const COOKIE = 'c9cb5466-8489-43b0-a88d-dcffce9fddcf';
const jar = vi.hoisted(() => ({
  token: undefined as string | undefined,
  protocol: 'http',
  set: vi.fn(),
}));
vi.mock('next/headers', () => ({ cookies: async () => ({
  get: (name: string) => name === REVIEW_BROWSER_COOKIE && jar.token ? { value: jar.token } : undefined,
  set: jar.set,
}), headers: async () => new Headers({ 'x-forwarded-proto': jar.protocol }) }));

let dir: string;
let previous: string | undefined;

beforeEach(() => {
  previous = process.env.SHIXI_DB;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-action-'));
  const file = path.join(dir, 'demo.db');
  const seedDb = openDatabase(file);
  seedEmptyDatabase(seedDb, new Date());
  closeDatabase(seedDb);
  process.env.SHIXI_DB = file;
  jar.token = COOKIE;
  jar.protocol = 'http';
  jar.set.mockClear();
});

afterEach(() => {
  closeDatabase(getDb());
  if (previous === undefined) delete process.env.SHIXI_DB;
  else process.env.SHIXI_DB = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});

it('B-19 persists the schedule, log and session position together', async () => {
  const initial = openReviewSession(reviewBrowserDigest(COOKIE)!);
  if (initial.phase !== 'active') throw new Error('missing fixture queue');
  const db = getDb();
  const before = db.select().from(cards).where(eq(cards.id, initial.card.id)).get()!;
  const beforeReviews = db.select().from(reviews).all().length;
  const result = await rateReviewSession(initial.step, 3);

  const after = db.select().from(cards).where(eq(cards.id, initial.card.id)).get()!;
  expect(after.reps).toBe((before.reps ?? 0) + 1);
  expect(new Date(after.due!).getTime()).toBeGreaterThan(new Date(before.due!).getTime());
  expect(db.select().from(reviews).all()).toHaveLength(beforeReviews + 1);
  expect(db.select().from(reviews).all().at(-1)).toMatchObject({ cardId: before.id, rating: 3 });
  expect(result).toMatchObject({ phase: 'active', index: 2, total: initial.total });
});

it('does not rate an arbitrary non-queued or non-adopted card', async () => {
  const initial = openReviewSession(reviewBrowserDigest(COOKIE)!);
  if (initial.phase !== 'active') throw new Error('missing fixture queue');
  const db = getDb();
  const beforeReviews = db.select().from(reviews).all().length;
  const pending = insertDrafts(initial.card.sourceId, [{
    q: 'pending card', one: 'answer', pts: [], deep: '', followups: [], difficulty: 1, kind: 'qa',
    quote: 'quote', quoteVerified: true, where: { kind: 'section', n: 1, title: 'Basics' },
  }], db)[0]!;
  expect(await rateReviewSession({ ...initial.step, cardId: pending.id }, 3)).toEqual(initial);
  expect(db.select().from(reviews).all()).toHaveLength(beforeReviews);
});

it('rejects a missing browser cookie or invalid rating', async () => {
  const initial = openReviewSession(reviewBrowserDigest(COOKIE)!);
  if (initial.phase !== 'active') throw new Error('missing fixture queue');
  await expect(rateReviewSession(initial.step, 5)).rejects.toThrow('invalid rating');
  jar.token = undefined;
  await expect(rateReviewSession(initial.step, 3)).rejects.toThrow('missing review browser');
});

it('parallel first bootstraps given the same persisted browser UUID return the same round and cookie', async () => {
  jar.token = undefined; // Both requests were dispatched before either response set a cookie.
  jar.protocol = 'https';
  const [first, second] = await Promise.all([bootstrapReviewSession(COOKIE), bootstrapReviewSession(COOKIE)]);
  expect(second).toEqual(first);
  expect(first).toMatchObject({ phase: 'active', index: 1 });
  expect(jar.set.mock.calls).toHaveLength(2);
  for (const call of jar.set.mock.calls) {
    expect(call).toEqual([REVIEW_BROWSER_COOKIE, COOKIE, expect.objectContaining({
      httpOnly: true, sameSite: 'lax', secure: true, path: '/review', expires: expect.any(Date),
    })]);
  }
  jar.token = COOKIE;
  expect(await bootstrapReviewSession('33e8214f-66ca-4b7a-a03f-72aaad241e7b')).toEqual(first);
  expect(jar.set.mock.calls).toHaveLength(2); // Existing valid cookie never rotates.
});

it('does not mint a browser identity during reconciliation; malformed bootstrap fails closed', async () => {
  jar.token = undefined;
  expect(await reconcileReviewSession()).toMatchObject({ phase: 'boot', index: 1 });
  await expect(bootstrapReviewSession('not-a-uuid')).rejects.toThrow('invalid review browser token');
  expect(jar.set).not.toHaveBeenCalled();
});

it('returns the normal empty projection and does not mint a cookie without a due card', async () => {
  jar.token = undefined;
  getDb().update(cards).set({ pausedAt: new Date().toISOString() }).run();
  await expect(reconcileReviewSession()).resolves.toMatchObject({ phase: 'empty', nextDue: 0 });
  expect(jar.set).not.toHaveBeenCalled();
});
