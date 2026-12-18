// @vitest-environment node
import fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/copy/zh-CN';
import { openDatabase, type Db } from '@/lib/db/client';
import { cards, runs } from '@/lib/db/schema';
import {
  claimBrowserAttempt,
  createSource,
  finishRun,
  getLatestRun,
  getRun,
  getSource,
  listSources,
  startRun,
} from '@/lib/db/repo';
import { FakeModelClient } from '@/lib/distill/client';
import { hasImportJob } from '@/lib/distill/jobs';
import { executePipeline, type PipelineInput } from '@/lib/distill/pipeline';
import { errorHelp } from '@/lib/derive/import';
import { getImportView } from '@/lib/view/live-import';
import type { BrowserRenderer, RenderedPage } from '@/lib/ingest/browser-render';
import { startBrowserAttempt } from './browser-attempt';

const longParagraph = '这是一段用于验证浏览器渲染提取与后续流程的中文正文，内容足够长，能够超过两百个非空白字符的判断门槛。'
  + '正文会进入分类、萃取、引用校验与课程页生成步骤，所有模型调用都使用仓库中的假客户端样例，不访问外网。'
  + '继续补充页面正文，覆盖章节切分与卡片生成过程，确保成功后产出待审草稿。'
  + '再补充一段说明：浏览器尝试成功后按照实际步骤记录日志，后续失败按实际出错步骤报告。';
const articleHtml = `<html><head><title>浏览器样例文章</title></head><body><article><h1>浏览器样例文章</h1>
  <h2>第一节</h2><p>${longParagraph}</p>
  <h2>第二节</h2><p>${longParagraph}</p></article></body></html>`;
const thinHtml = '<html><head><title>短文</title></head><body><article><p>只有几个字</p></article></body></html>';
const challengeHtml = '<html><head><title>Just a moment...</title></head><body>Checking your browser before accessing.</body></html>';
const loginWallHtml = '<html><head><title>登录</title></head><body><form><input type="password"><button>登录</button></form></body></html>';

let server: Server;
let base = '';
let requests: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    requests.push(pathname);
    if (pathname === '/article') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(articleHtml);
      return;
    }
    if (pathname === '/thin') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(thinHtml);
      return;
    }
    if (pathname === '/challenge') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(challengeHtml);
      return;
    }
    if (pathname === '/login401') {
      res.writeHead(401, { 'content-type': 'text/html; charset=utf-8' });
      res.end(loginWallHtml);
      return;
    }
    if (pathname === '/login403') {
      res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' });
      res.end(loginWallHtml);
      return;
    }
    if (pathname === '/other500') {
      res.writeHead(500, { 'content-type': 'text/html; charset=utf-8' });
      res.end('server error');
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

let dir: string;
let db: Db;

beforeEach(() => {
  requests = [];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-browser-attempt-'));
  db = openDatabase(path.join(dir, 'test.db'));
});

afterEach(() => {
  db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function client(extra: ConstructorParameters<typeof FakeModelClient>[0] = {}) {
  return new FakeModelClient({
    fixtureDir: 'test/fixtures/model',
    classifyFixture: 'classify-article',
    distillFixture: 'distill-article',
    ...extra,
  });
}

async function ordinaryLink(pathname: string, model = client()) {
  const url = `${base}${pathname}`;
  const source = createSource({
    kind: 'web', title: url, url, status: 'running',
    options: { deck: 'auto', kind: 'auto', size: 'standard' },
  }, db);
  const run = startRun(source.id, db);
  const input: PipelineInput = { mode: 'link', url, deckId: null, kind: 'auto', size: 'standard' };
  await executePipeline(source.id, run.id, input, { db, client: model });
  return { source: getSource(source.id, db)!, run: getLatestRun(source.id, db)!, input };
}

async function waitForRunningToEnd(sourceId: string) {
  for (let i = 0; i < 200; i += 1) {
    if (!hasImportJob(sourceId) && getImportView(sourceId, db).phase !== 'running') return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('browser attempt timed out');
}

function pendingCards(sourceId: string) {
  return db.select().from(cards).where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).all();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

const baseRender = async (): Promise<RenderedPage> => ({ status: 200, finalUrl: `${base}/article`, html: articleHtml });

describe('P1-06 browser attempt', () => {
  it.each([
    ['401 + browser unavailable', '/login401', async (): Promise<RenderedPage> => { throw new Error('chromium missing'); }],
    ['403 + browser timeout', '/login403', async (): Promise<RenderedPage> => { throw new Error('timed out'); }],
    ['403 + challenge page', '/login403', async (): Promise<RenderedPage> => ({ status: 200, finalUrl: `${base}/challenge`, html: challengeHtml })],
    ['401 + login wall', '/login401', async (): Promise<RenderedPage> => ({ status: 200, finalUrl: `${base}/login401`, html: loginWallHtml })],
    ['thin + render 403 cross', '/thin', async (): Promise<RenderedPage> => ({ status: 403, finalUrl: `${base}/thin`, html: '' })],
    ['thin + still short', '/thin', async (): Promise<RenderedPage> => ({ status: 200, finalUrl: `${base}/thin`, html: thinHtml })],
  ] as const)('P106-02 restores original failure for %s', async (_name, pathname, render) => {
    const first = await ordinaryLink(pathname);
    expect(['login', 'thin']).toContain(first.source.failReason);
    const failedRun = getLatestRun(first.source.id, db)!;
    const originalLog = failedRun.log.map((line) => ({ ...line }));

    const view = getImportView(first.source.id, db);
    expect(view.phase).toBe('error');
    expect(view.browserAction).toBe(true);

    const started = await startBrowserAttempt(first.source.id, { db, client: client(), render });
    expect(started.ok).toBe(true);
    await waitForRunningToEnd(first.source.id);

    const latest = getLatestRun(first.source.id, db)!;
    expect(latest.kind).toBe('browser');
    expect(latest.status).toBe('failed');
    expect(latest.log).toEqual(originalLog.map((line, index) =>
      index === originalLog.length - 1 ? { ...line, browserFailed: true } : line));
    expect(latest.log.at(-1)!.detail).toBe(originalLog.at(-1)!.detail);
    expect(getSource(first.source.id, db)).toMatchObject({ status: 'failed', failReason: first.source.failReason });
    expect(pendingCards(first.source.id)).toHaveLength(0);

    const after = getImportView(first.source.id, db);
    expect(after.phase).toBe('error');
    expect(after.error).toEqual({ reason: first.source.failReason });
    expect(after.summary).toEqual({ kind: 'stopped' });
    expect(after.browserAction).toBeUndefined();
    expect(after.log.at(-1)).toMatchObject({ status: 'err', browserFailed: true });
    expect(errorHelp(after.error!.reason, 'link').showSwitch).toBe(true);

    const renderer = vi.fn<BrowserRenderer>();
    const again = await startBrowserAttempt(first.source.id, { db, client: client(), render: renderer });
    expect(again).toMatchObject({ ok: false, status: 409 });
    expect(renderer).not.toHaveBeenCalled();
    expect(db.select().from(runs).where(eq(runs.sourceId, first.source.id)).all()).toHaveLength(2);
  });

  it('P106-03/P106-04 locks at start, survives refresh/reconnect and runs once under concurrent requests', async () => {
    const first = await ordinaryLink('/thin');
    expect(getImportView(first.source.id, db).browserAction).toBe(true);
    const pending = deferred<RenderedPage>();
    const renderer = vi.fn<BrowserRenderer>(() => pending.promise);
    const [a, b] = await Promise.all([
      startBrowserAttempt(first.source.id, { db, client: client(), render: renderer }),
      startBrowserAttempt(first.source.id, { db, client: client(), render: renderer }),
    ]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(a.ok || b.ok ? [a, b].find((entry) => !entry.ok) : null).toMatchObject({ status: 409 });
    expect(renderer).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 3; i += 1) {
      const view = getImportView(first.source.id, db);
      expect(view.phase).toBe('running');
      expect(view.browserAction).toBeUndefined();
      expect(view.log).toEqual([{ step: 'fetch', status: 'run', detail: t('import.log.browser.running') }]);
    }
    expect(await startBrowserAttempt(first.source.id, { db, client: client(), render: renderer }))
      .toMatchObject({ ok: false, status: 409 });
    expect(renderer).toHaveBeenCalledTimes(1);

    pending.resolve({ status: 200, finalUrl: `${base}/article`, html: articleHtml });
    await waitForRunningToEnd(first.source.id);
    const view = getImportView(first.source.id, db);
    expect(view.phase).toBe('review');
    expect(view.browserAction).toBeUndefined();
    expect(pendingCards(first.source.id).length).toBeGreaterThan(0);
    expect(view.log[0]).toMatchObject({ step: 'fetch', status: 'ok', detail: t('import.log.browser.done') });
    expect(view.log[1].step).toBe('extract');
    expect(view.log.map((line) => line.step)).toEqual(['fetch', 'extract', 'classify', 'distill', 'verify', 'lesson']);
    expect(await startBrowserAttempt(first.source.id, { db, client: client(), render: renderer }))
      .toMatchObject({ ok: false, status: 409 });
    expect(renderer).toHaveBeenCalledTimes(1);
    expect(requests.filter((entry) => entry === '/thin')).toHaveLength(1);
  });

  it('P106-03 keeps the browser action off for other failures and rejects them with 409', async () => {
    const unreachable = await ordinaryLink('/other500');
    expect(unreachable.source.failReason).toBe('unreachable');

    const api = await ordinaryLink('/article', client({ failOn: 'classify', failCode: '500' }));
    expect(api.source.failReason).toBe('api');

    const empty = await ordinaryLink('/article', client({ distillFixture: 'distill-empty' }));
    expect(empty.source.failReason).toBe('empty');

    const scanned = createSource({
      kind: 'pdf', title: 'scanned.pdf', status: 'running', fileName: 'scanned.pdf',
      options: { deck: 'auto', kind: 'auto', size: 'standard' },
    }, db);
    const scannedRun = startRun(scanned.id, db);
    await executePipeline(scanned.id, scannedRun.id, {
      mode: 'pdf', fileName: 'scanned.pdf', kind: 'auto', size: 'standard',
    }, {
      db,
      client: client(),
      pdfData: new Uint8Array(fs.readFileSync('test/fixtures/ingest/scanned.pdf')),
      pdfPages: 1,
    });
    expect(getSource(scanned.id, db)!.failReason).toBe('scanned');

    const tooLarge = createSource({
      kind: 'pdf', title: 'big.pdf', status: 'running', fileName: 'big.pdf',
      options: { deck: 'auto', kind: 'auto', size: 'standard' },
    }, db);
    const tooLargeRun = startRun(tooLarge.id, db);
    await executePipeline(tooLarge.id, tooLargeRun.id, {
      mode: 'pdf', fileName: 'big.pdf', kind: 'auto', size: 'standard',
    }, {
      db,
      client: client(),
      pdfData: new Uint8Array(fs.readFileSync('test/fixtures/ingest/text.pdf')),
      pdfPages: 301,
    });
    expect(getSource(tooLarge.id, db)!.failReason).toBe('tooLarge');

    const manualCases = [
      ['noKey', 'web', 'https://example.dev/page', 'fetch', t('import.log.err.noKey')],
      ['unexpected', 'web', 'https://example.dev/page', 'classify', t('import.log.err.unexpected', { name: 'TypeError' })],
    ] as const;
    const manualIds: string[] = [];
    for (const [reason, kind, url, step, detail] of manualCases) {
      const row = createSource({
        kind, title: url, url, status: 'failed', failReason: reason,
        options: { deck: 'auto', kind: 'auto', size: 'standard' },
      }, db);
      const run = startRun(row.id, db);
      finishRun(run.id, { status: 'failed', seconds: 0.2, log: [{ step, status: 'err', detail, seconds: 0.2 }] }, db);
      manualIds.push(row.id);
    }

    const allIds = [
      unreachable.source.id, api.source.id, empty.source.id, scanned.id, tooLarge.id, ...manualIds,
    ];
    const renderer = vi.fn<BrowserRenderer>(baseRender);
    for (const id of allIds) {
      const view = getImportView(id, db);
      expect(view.phase).toBe('error');
      expect(view.browserAction).toBeUndefined();
      expect(await startBrowserAttempt(id, { db, client: client(), render: renderer }))
        .toMatchObject({ ok: false, status: 409 });
    }
    expect(renderer).not.toHaveBeenCalled();
    expect(listSources(db).length).toBe(allIds.length);
  });

  it('P106-03 claimBrowserAttempt is one-shot and persists browser_attempted_at', () => {
    const url = `${base}/thin`;
    const source = createSource({
      kind: 'web', title: url, url, status: 'failed', failReason: 'thin',
      options: { deck: 'auto', kind: 'auto', size: 'standard' },
    }, db);
    const run = startRun(source.id, db);
    finishRun(run.id, {
      status: 'failed',
      seconds: 0.2,
      log: [
        { step: 'fetch', status: 'ok', detail: t('import.log.fetch', { name: 'thin', kb: '0.1' }), seconds: 0.1 },
        { step: 'extract', status: 'err', detail: t('import.log.err.thin', { chars: '5' }), seconds: 0.1 },
      ],
    }, db);
    expect(claimBrowserAttempt(run.id, db)).toBe(true);
    const persisted = getRun(run.id, db)!;
    expect(persisted.browserAttemptedAt).toEqual(expect.any(String));
    expect(claimBrowserAttempt(run.id, db)).toBe(false);
    const raw = db.$client.prepare('select browser_attempted_at as at from runs where id = ?').get(run.id) as { at: string | null };
    expect(raw.at).toBe(persisted.browserAttemptedAt);
    expect(getRun(run.id, db)!.browserAttemptedAt).toBe(persisted.browserAttemptedAt);
  });

  it('P106-03 returns 404 for unknown sources and refuses while an import is running', async () => {
    expect(await startBrowserAttempt('missing', { db, client: client(), render: baseRender }))
      .toMatchObject({ ok: false, status: 404 });

    const url = `${base}/article`;
    const source = createSource({
      kind: 'web', title: url, url, status: 'running',
      options: { deck: 'auto', kind: 'auto', size: 'standard' },
    }, db);
    startRun(source.id, db);
    const renderer = vi.fn<BrowserRenderer>(baseRender);
    expect(await startBrowserAttempt(source.id, { db, client: client(), render: renderer }))
      .toMatchObject({ ok: false, status: 409 });
    expect(renderer).not.toHaveBeenCalled();
  });
});
