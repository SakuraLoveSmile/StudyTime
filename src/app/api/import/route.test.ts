// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { closeDatabase, getDb } from '@/lib/db/client';
import { getImportView } from '@/lib/view/live-import';
import { cards } from '@/lib/db/schema';
import { adoptDrafts } from '@/app/actions/drafts';
import { POST as importPost } from './route';
import { POST as rerunPost } from './[id]/rerun/route';

const text = 'TCP establishes a connection with a three-way handshake. HTTP caching has strong and negotiated modes. '
  + 'CDN edge nodes go back to the origin when they miss. '.repeat(8);

let dir: string | null = null;
const saved = { db: process.env.SHIXI_DB, fake: process.env.SHIXI_FAKE_MODEL, delay: process.env.SHIXI_FAKE_MODEL_DELAY_MS };

afterEach(() => {
  try { closeDatabase(getDb()); } catch { /* closed */ }
  for (const [key, value] of [
    ['SHIXI_DB', saved.db], ['SHIXI_FAKE_MODEL', saved.fake], ['SHIXI_FAKE_MODEL_DELAY_MS', saved.delay],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = null;
});

function setup() {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-api-'));
  process.env.SHIXI_DB = path.join(dir, 'test.db');
  process.env.SHIXI_FAKE_MODEL = '1';
  process.env.SHIXI_FAKE_MODEL_DELAY_MS = '0';
}

async function postText(): Promise<string> {
  const form = new FormData();
  form.set('mode', 'text');
  form.set('text', text);
  form.set('deck', 'auto');
  form.set('kind', 'auto');
  form.set('size', 'standard');
  const response = await importPost(new Request('http://localhost/api/import', { method: 'POST', body: form }));
  expect(response.status).toBe(202);
  return ((await response.json()) as { sourceId: string }).sourceId;
}

async function waitForReview(sourceId: string) {
  for (let i = 0; i < 100; i += 1) {
    const view = getImportView(sourceId);
    if (view.phase === 'review') return view;
    if (view.phase === 'error') throw new Error(`import failed: ${view.error?.reason}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('import timed out');
}

describe('import API', () => {
  it('starts a text import and streams to review with drafts', async () => {
    setup();
    const sourceId = await postText();
    const view = await waitForReview(sourceId);
    expect(view.drafts!.total).toBeGreaterThan(0);
    expect(view.log.map((line) => line.step)).toEqual(['extract', 'classify', 'distill', 'verify', 'lesson']);
    expect(view.summary).toMatchObject({ kind: 'done' });
  });

  it('reruns the same source and replaces pending drafts', async () => {
    setup();
    const sourceId = await postText();
    const first = await waitForReview(sourceId);
    const before = first.drafts!.rows.map((row) => row.id);
    const response = await rerunPost(new Request('http://localhost/api/import/x/rerun', { method: 'POST' }), {
      params: Promise.resolve({ id: sourceId }),
    });
    expect(response.status).toBe(202);
    const second = await waitForReview(sourceId);
    expect(new Set(second.drafts!.rows.map((row) => row.id))).not.toEqual(new Set(before));
  });

  it('B-13 rerun keeps adopted cards when pending drafts are replaced', async () => {
    setup();
    const sourceId = await postText();
    await waitForReview(sourceId);
    const db = getDb();
    const pending = db.select().from(cards).all().filter((card) => card.status === 'pending');
    await adoptDrafts(sourceId, [pending[0]!.id]);
    const adopted = db.select().from(cards).all().filter((card) => card.status === 'adopted').length;
    expect(adopted).toBe(1);

    const response = await rerunPost(new Request('http://localhost/api/import/x/rerun', { method: 'POST' }), {
      params: Promise.resolve({ id: sourceId }),
    });
    expect(response.status).toBe(202);
    await waitForReview(sourceId);
    expect(db.select().from(cards).all().filter((card) => card.status === 'adopted')).toHaveLength(1);
  });

  it('turns an oversized PDF into a failed source with the tooLarge reason', async () => {
    setup();
    const form = new FormData();
    form.set('mode', 'pdf');
    form.set('file', new File([new Uint8Array(31 * 1024 * 1024)], 'big.pdf', { type: 'application/pdf' }));
    const response = await importPost(new Request('http://localhost/api/import', { method: 'POST', body: form }));
    expect(response.status).toBe(202);
    const { sourceId } = await response.json() as { sourceId: string };
    const view = getImportView(sourceId);
    expect(view.phase).toBe('error');
    expect(view.error).toEqual({ reason: 'tooLarge' });
  });

  it('rejects short pasted text', async () => {
    setup();
    const form = new FormData();
    form.set('mode', 'text');
    form.set('text', 'too short');
    const response = await importPost(new Request('http://localhost/api/import', { method: 'POST', body: form }));
    expect(response.status).toBe(400);
  });
});