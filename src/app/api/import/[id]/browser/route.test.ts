// @vitest-environment node
import fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { desc, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { t } from '@/copy/zh-CN';
import { closeDatabase, getDb } from '@/lib/db/client';
import { cards, runs } from '@/lib/db/schema';
import { getLatestRun } from '@/lib/db/repo';
import { getImportView } from '@/lib/view/live-import';
import { POST as importPost } from '@/app/api/import/route';
import { POST as rerunPost } from '@/app/api/import/[id]/rerun/route';
import { POST as browserPost } from './route';

const longParagraph = 'This local sample article renders through a browser script and is intentionally long enough to pass the two hundred non whitespace character threshold. '
  + 'It continues into classification, distillation, quote verification and lesson generation using the fake model fixtures in the repository without any external network access. '
  + 'Additional sentences keep the body substantial so the draft review list is produced after the browser attempt succeeds. '
  + 'The final sentence documents that later failures report the actual step instead of the original fetch failure.';
const loginWallHtml = '<html><head><title>Sign in</title></head><body><form><input type="password"><button>Sign in</button></form></body></html>';

function numericPattern(template: string, numbers: string[]): RegExp {
  let escaped = template.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const number of numbers) escaped = escaped.replace(number, '\\d+');
  return new RegExp(`^${escaped}$`);
}

const thinPattern = numericPattern(t('import.log.err.thin', { chars: '987654' }), ['987654']);
const extractPattern = numericPattern(
  t('import.log.extract.web', { chars: '987654', sections: '321' }),
  ['987654', '321'],
);

let server: Server;
let base = '';
let requests: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    requests.push(pathname);
    if (pathname === '/script') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<html><head><title>Script sample</title></head><body><div id="app">Loading</div>
        <script>window.addEventListener('load', () => { document.getElementById('app').innerHTML =
          '<article><h1>Script sample article</h1><h2>Part one</h2><p>${longParagraph}</p><h2>Part two</h2><p>${longParagraph}</p></article>'; });</script></body></html>`);
      return;
    }
    if (pathname === '/login403') {
      res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' });
      res.end(loginWallHtml);
      return;
    }
    res.writeHead(404).end('not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('server address missing');
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

let dir: string | null = null;
const saved = { db: process.env.SHIXI_DB, fake: process.env.SHIXI_FAKE_MODEL, delay: process.env.SHIXI_FAKE_MODEL_DELAY_MS };

beforeEach(() => {
  requests = [];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-browser-route-'));
  process.env.SHIXI_DB = path.join(dir, 'test.db');
  process.env.SHIXI_FAKE_MODEL = '1';
  process.env.SHIXI_FAKE_MODEL_DELAY_MS = '0';
});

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

async function startLink(url: string): Promise<string> {
  const form = new FormData();
  form.set('mode', 'link');
  form.set('url', url);
  form.set('deck', 'auto');
  form.set('kind', 'auto');
  form.set('size', 'standard');
  const response = await importPost(new Request('http://localhost/api/import', { method: 'POST', body: form }));
  expect(response.status).toBe(202);
  return ((await response.json()) as { sourceId: string }).sourceId;
}

async function browserRequest(id: string): Promise<Response> {
  return browserPost(new Request(`http://localhost/api/import/${id}/browser`, { method: 'POST' }), {
    params: Promise.resolve({ id }),
  });
}

async function rerunRequest(id: string): Promise<Response> {
  return rerunPost(new Request(`http://localhost/api/import/${id}/rerun`, { method: 'POST' }), {
    params: Promise.resolve({ id }),
  });
}

async function waitForPhase(sourceId: string, phase: 'error' | 'review') {
  for (let i = 0; i < 600; i += 1) {
    const view = getImportView(sourceId);
    if (view.phase === phase) return view;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`timed out waiting for ${phase}`);
}

function pendingCount(sourceId: string): number {
  return getDb().select().from(cards).where(eq(cards.sourceId, sourceId)).all()
    .filter((card) => card.status === 'pending').length;
}

function runCount(sourceId: string): number {
  return getDb().select().from(runs).where(eq(runs.sourceId, sourceId)).all().length;
}

describe('P1-06 browser route', () => {
  it('P106-01/P106-04 runs the local script page once via real headless Chromium and never repeats on refresh or rerun', async () => {
    const url = `${base}/script`;
    const sourceId = await startLink(url);
    const firstError = await waitForPhase(sourceId, 'error');
    expect(firstError.browserAction).toBe(true);
    expect(firstError.error).toEqual({ reason: 'thin' });
    expect(firstError.log.map((line) => line.step)).toEqual(['fetch', 'extract']);
    expect(firstError.log[1]).toMatchObject({ step: 'extract', status: 'err' });
    expect(firstError.log[1].detail).toMatch(thinPattern);
    expect(requests.filter((pathname) => pathname === '/script')).toHaveLength(1);
    expect(runCount(sourceId)).toBe(1);

    // Not clicking must not launch the browser or create a browser run.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(getImportView(sourceId)).toMatchObject({ phase: 'error', browserAction: true });
    expect(requests.filter((pathname) => pathname === '/script')).toHaveLength(1);
    expect(runCount(sourceId)).toBe(1);

    const [first, second] = await Promise.all([browserRequest(sourceId), browserRequest(sourceId)]);
    expect([first.status, second.status].sort()).toEqual([202, 409]);
    const reviewed = await waitForPhase(sourceId, 'review');
    expect(reviewed.browserAction).toBeUndefined();
    expect(reviewed.log.map((line) => line.step)).toEqual(['fetch', 'extract', 'classify', 'distill', 'verify', 'lesson']);
    expect(reviewed.log[0]).toMatchObject({ step: 'fetch', status: 'ok', detail: t('import.log.browser.done') });
    expect(reviewed.log[1].detail).toMatch(extractPattern);
    expect(reviewed.drafts!.total).toBeGreaterThan(0);
    expect(pendingCount(sourceId)).toBe(reviewed.drafts!.total);
    expect(requests.filter((pathname) => pathname === '/script')).toHaveLength(2);
    expect(runCount(sourceId)).toBe(2);
    const browserRun = getLatestRun(sourceId, getDb())!;
    expect(browserRun.kind).toBe('browser');
    expect(browserRun.status).toBe('done');

    // Refresh, revisit and a repeated request cannot start another attempt.
    expect(getImportView(sourceId)).toMatchObject({ phase: 'review' });
    expect((await browserRequest(sourceId)).status).toBe(409);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(requests.filter((pathname) => pathname === '/script')).toHaveLength(2);
    expect(runCount(sourceId)).toBe(2);

    // Manual rerun is a new ordinary import and gets its own single browser attempt after failing again.
    const rerun = await rerunRequest(sourceId);
    expect(rerun.status).toBe(202);
    const secondError = await waitForPhase(sourceId, 'error');
    expect(secondError.browserAction).toBe(true);
    expect(secondError.error).toEqual({ reason: 'thin' });
    expect(requests.filter((pathname) => pathname === '/script')).toHaveLength(3);
    expect(runCount(sourceId)).toBe(3);
    const rerunOrdinary = getDb().select().from(runs).where(eq(runs.sourceId, sourceId))
      .orderBy(desc(runs.startedAt)).all()[0]!;
    expect(rerunOrdinary).toMatchObject({ kind: 'import', status: 'failed', browserAttemptedAt: null });

    const retry = await browserRequest(sourceId);
    expect(retry.status).toBe(202);
    const reviewedAgain = await waitForPhase(sourceId, 'review');
    expect(reviewedAgain.log[0]).toMatchObject({ step: 'fetch', status: 'ok', detail: t('import.log.browser.done') });
    expect(reviewedAgain.drafts!.total).toBeGreaterThan(0);
    expect(requests.filter((pathname) => pathname === '/script')).toHaveLength(4);
    expect(runCount(sourceId)).toBe(4);
    expect((await browserRequest(sourceId)).status).toBe(409);
  }, 60_000);

  it('P106-02 restores the original 403 login failure after a real browser attempt and rejects repeats', async () => {
    const sourceId = await startLink(`${base}/login403`);
    const first = await waitForPhase(sourceId, 'error');
    expect(first.error).toEqual({ reason: 'login' });
    expect(first.browserAction).toBe(true);
    expect(first.log).toHaveLength(1);
    expect(first.log[0]).toMatchObject({ step: 'fetch', status: 'err', detail: t('import.log.err.login', { status: 403 }) });

    const response = await browserRequest(sourceId);
    expect(response.status).toBe(202);
    const after = await waitForPhase(sourceId, 'error');
    expect(after.error).toEqual({ reason: 'login' });
    expect(after.browserAction).toBeUndefined();
    expect(after.summary).toEqual({ kind: 'stopped' });
    expect(after.drafts).toBeUndefined();
    expect(after.log).toHaveLength(1);
    expect(after.log[0]).toMatchObject({
      step: 'fetch', status: 'err', detail: t('import.log.err.login', { status: 403 }),
      browserFailed: true,
    });
    expect(after.log[0]!.seconds).toBe(first.log[0]!.seconds);
    expect(requests.filter((pathname) => pathname === '/login403')).toHaveLength(2);
    expect(runCount(sourceId)).toBe(2);
    expect(pendingCount(sourceId)).toBe(0);
    expect((await browserRequest(sourceId)).status).toBe(409);
    expect((await browserPost(new Request('http://localhost/api/import/missing/browser', { method: 'POST' }), {
      params: Promise.resolve({ id: 'missing' }),
    })).status).toBe(404);
  }, 40_000);
});
