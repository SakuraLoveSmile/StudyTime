// @vitest-environment node
import fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { t } from '@/copy/zh-CN';
import { closeDatabase, getDb } from '@/lib/db/client';
import { getLatestRun } from '@/lib/db/repo';
import { FakeModelClient } from '@/lib/distill/client';
import { startBrowserAttempt } from '@/lib/distill/browser-attempt';
import { hasImportJob } from '@/lib/distill/jobs';
import { getImportView } from '@/lib/view/live-import';
import type { ImportView } from '@/lib/view/types';
import { POST as importPost } from '@/app/api/import/route';
import { GET as eventsGet } from './route';
import { POST as browserPost } from '../browser/route';

const thinHtml = '<html><head><title>Short page</title></head><body><article><p>Too short.</p></article></body></html>';

function numericPattern(template: string, numbers: string[]): RegExp {
  let escaped = template.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const number of numbers) escaped = escaped.replace(number, '\\d+');
  return new RegExp(`^${escaped}$`);
}

const thinPattern = numericPattern(t('import.log.err.thin', { chars: '987654' }), ['987654']);

let server: Server;
let base = '';
let hits = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    if (pathname === '/slow-thin') {
      hits += 1;
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(thinHtml);
      }, 500);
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
  hits = 0;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-events-route-'));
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

async function readAll(response: Response): Promise<string> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return text;
}

function parseEvents(text: string): ImportView[] {
  return text.split('\n\n')
    .map((block) => block.trim())
    .filter((block) => block.startsWith('data: '))
    .map((block) => JSON.parse(block.slice('data: '.length)) as ImportView);
}

async function waitFor(predicate: () => boolean, label: string) {
  for (let i = 0; i < 300; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`timed out waiting for ${label}`);
}

describe('P1-06 import events SSE regression', () => {
  it('P106-03 pushes the initial thin error view with browserAction while the job is still registered, then locks the attempt', async () => {
    const url = `${base}/slow-thin`;
    const sourceId = await startLink(url);

    // While the ordinary fetch is still in flight the source is running: no action, no attempt.
    const running = getImportView(sourceId);
    expect(running.phase).toBe('running');
    expect(running.browserAction).toBeUndefined();
    expect(hasImportJob(sourceId)).toBe(true);
    expect((await browserRequest(sourceId)).status).toBe(409);

    const response = await eventsGet(new Request(`http://localhost/api/import/${sourceId}/events`), {
      params: Promise.resolve({ id: sourceId }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const events = parseEvents(await readAll(response));
    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(events[0]).toMatchObject({ phase: 'running' });
    expect(events[0].browserAction).toBeUndefined();

    const pushed = events.at(-1)!;
    expect(pushed).toMatchObject({ phase: 'error', browserAction: true, error: { reason: 'thin' } });
    expect(pushed.log.at(-1)).toMatchObject({ step: 'extract', status: 'err' });
    expect(pushed.log.at(-1)!.detail).toMatch(thinPattern);

    await waitFor(() => !hasImportJob(sourceId), 'job cleanup');
    expect(getImportView(sourceId)).toMatchObject({ phase: 'error', browserAction: true, error: { reason: 'thin' } });

    const model = new FakeModelClient({
      fixtureDir: 'test/fixtures/model',
      classifyFixture: 'classify-article',
      distillFixture: 'distill-article',
    });
    const started = await startBrowserAttempt(sourceId, {
      db: getDb(),
      client: model,
      render: async () => ({ status: 200, finalUrl: url, html: thinHtml }),
    });
    expect(started.ok).toBe(true);
    await waitFor(() => !hasImportJob(sourceId) && getImportView(sourceId).phase === 'error', 'browser failure');
    expect(getLatestRun(sourceId, getDb())!.kind).toBe('browser');
    expect(getImportView(sourceId).browserAction).toBeUndefined();
    expect((await browserRequest(sourceId)).status).toBe(409);
    expect(hits).toBe(1);
  }, 15_000);
});
