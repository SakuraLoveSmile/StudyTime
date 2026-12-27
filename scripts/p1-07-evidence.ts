import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import Database from 'better-sqlite3';
import { chromium, type Browser, type BrowserContext, type Download, type Page, type Route } from '@playwright/test';

interface Options {
  suite: 'interactions' | 'measure' | 'address';
  url: string;
  db?: string;
  out: string;
  label: string;
}

const { values } = parseArgs({ options: {
  suite: { type: 'string', default: 'interactions' },
  url: { type: 'string' },
  db: { type: 'string' },
  out: { type: 'string' },
  label: { type: 'string', default: 'prod' },
} });
assert(values.url, 'missing --url');
assert(values.out, 'missing --out');
const options: Options = {
  suite: (values.suite ?? 'interactions') as Options['suite'],
  url: values.url as string,
  db: values.db,
  out: values.out as string,
  label: values.label ?? 'prod',
};

mkdirSync(options.out, { recursive: true });
const EVIDENCE = join(options.out, 'evidence');
mkdirSync(EVIDENCE, { recursive: true });

function writeEvidence(name: string, lines: string[]): void {
  writeFileSync(join(EVIDENCE, name), `${lines.join('\n')}\n`);
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => { resolve = res; });
  return { promise, resolve };
}

async function waitUntil(predicate: () => boolean, label: string, timeout = 3000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`timed out waiting for ${label}`);
}

function signedExport(kind: 'backup' | 'csv', bytes?: Buffer, headersOverride: Record<string, string | null> = {}) {
  const backup = kind === 'backup';
  const body = bytes ?? (backup ? Buffer.from('PK\u0003\u0004 controlled backup payload') : Buffer.from('#separator:Comma\r\n#html:false\r\n#columns:Front,Back\r\n"题","答"'));
  const digest = createHash('sha256').update(body).digest('hex');
  const headers: Record<string, string> = {
    'Content-Type': backup ? 'application/zip' : 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${backup ? 'shixi-backup-20261217T000000Z.zip' : 'shixi-anki-20261217T000000Z.csv'}"`,
    'X-Shixi-Bytes': String(body.byteLength),
    'X-Shixi-SHA256': digest,
    'Cache-Control': 'private, no-store, no-transform',
    'X-Content-Type-Options': 'nosniff',
  };
  for (const [key, value] of Object.entries(headersOverride)) {
    if (value === null) delete headers[key];
    else headers[key] = value;
  }
  return { status: 200, headers, body };
}

function unzipStore(buffer: Buffer): Map<string, Buffer> {
  const eocd = buffer.length - 22;
  assert.equal(buffer.readUInt32LE(eocd), 0x06054b50, 'EOCD signature');
  const count = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  const entries = new Map<string, Buffer>();
  for (let index = 0; index < count; index += 1) {
    assert.equal(buffer.readUInt32LE(cursor), 0x02014b50, 'central header');
    const method = buffer.readUInt16LE(cursor + 10);
    const size = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('ascii');
    cursor += 46 + nameLength + extraLength + commentLength;
    assert.equal(method, 0, 'ZIP STORE method');
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    entries.set(name, buffer.subarray(start, start + size));
  }
  return entries;
}

class Session {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly requests: string[] = [];
  readonly downloads: Download[] = [];
  readonly requestHeaders: Record<string, string>[] = [];
  constructor(context: BrowserContext, page: Page) {
    this.context = context;
    this.page = page;
    page.on('request', (request) => {
      if (request.url().includes('/api/exports/')) {
        this.requests.push(request.url());
        this.requestHeaders.push(request.headers());
      }
    });
    page.on('download', (download) => { this.downloads.push(download); });
  }
  async close(): Promise<void> { await this.context.close(); }
}

async function openPage(
  browser: Browser,
  opts: { width?: number; height?: number; hasTouch?: boolean; handler?: (route: Route) => Promise<void> } = {},
): Promise<Session> {
  const context = await browser.newContext({
    viewport: { width: opts.width ?? 1280, height: opts.height ?? 900 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
    hasTouch: opts.hasTouch ?? false,
    acceptDownloads: true,
  });
  await context.addInitScript('globalThis.__name = (target) => target;');
  const page = await context.newPage();
  const session = new Session(context, page);
  if (opts.handler) await page.route('**/api/exports/**', opts.handler);
  return session;
}

async function gotoExport(page: Page): Promise<void> {
  await page.goto(`${options.url}/settings`);
  await page.getByTestId('ex-section').waitFor({ state: 'visible' });
  await page.getByTestId('st-page').waitFor({ state: 'visible' });
}

async function downloadBytes(download: Download): Promise<Buffer> {
  const path = await download.path();
  assert(path, 'download path');
  return readFileSync(path);
}

async function installFocusTrace(page: Page): Promise<void> {
  await page.evaluate(() => {
    const store = window as typeof window & { __focusTrace?: Record<string, unknown>[] };
    store.__focusTrace = [];
    document.addEventListener('blur', (event) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      store.__focusTrace!.push({
        type: 'blur',
        testid: target.dataset?.testid ?? null,
        tag: target.tagName,
        disabled: target.hasAttribute('disabled'),
        hidden: target.hasAttribute('hidden'),
      });
    }, true);
  });
}

async function observe(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => {
    const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const active = document.activeElement as HTMLElement | null;
    const rect = (id: string) => {
      const el = q(id);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    return {
      backup: q('ex-backup')?.textContent,
      anki: q('ex-anki')?.textContent,
      backupDisabled: q('ex-backup')?.hasAttribute('disabled'),
      ankiDisabled: q('ex-anki')?.hasAttribute('disabled'),
      backupBusy: q('ex-backup')?.getAttribute('aria-busy'),
      ankiBusy: q('ex-anki')?.getAttribute('aria-busy'),
      status: q('ex-status')?.textContent,
      statusHidden: q('ex-status')?.hasAttribute('hidden'),
      retryHidden: q('ex-retry')?.hasAttribute('hidden'),
      retryVisible: q('ex-retry') ? !q('ex-retry')!.hidden : false,
      active: active?.dataset?.testid ?? active?.tagName ?? null,
      statusRect: rect('ex-status'),
      retryRect: rect('ex-retry'),
      focusTrace: (window as typeof window & { __focusTrace?: Record<string, unknown>[] }).__focusTrace ?? [],
    };
  });
}

async function interactionsSuite(browser: Browser): Promise<void> {
  const version = browser.version();
  const baseLines = [
    `environment: ${process.platform} ${process.arch}, Node ${process.version}, Chrome ${version}, DPR 2, URL ${options.url}, label ${options.label}`,
  ];

  // I-01: backup click with held response enters backup-busy.
  {
    const gate = deferred();
    const session = await openPage(browser, { handler: async (route) => { await gate.promise; await route.abort(); } });
    try {
      await gotoExport(session.page);
      await installFocusTrace(session.page);
      await session.page.getByTestId('ex-backup').focus();
      await session.page.getByTestId('ex-backup').click();
      await session.page.getByTestId('ex-backup').waitFor({ state: 'visible' });
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('正在导出…'));
      const state = await observe(session.page);
      assert.ok((state.focusTrace as { testid?: string; disabled?: boolean }[]).some((entry) => entry.testid === 'ex-backup' && entry.disabled === true), 'backup busy focus loss observed while disabled');
      assert.equal(state.backup, '导出中…');
      assert.equal(state.anki, '导出 Anki CSV');
      assert.equal(state.backupDisabled, true);
      assert.equal(state.ankiDisabled, true);
      assert.equal(state.backupBusy, 'true');
      assert.notEqual(state.ankiBusy, 'true');
      assert.equal(state.statusHidden, false);
      assert.match(String(state.status), /正在导出…正在准备数据库副本和 JSON。/);
      assert.equal(state.retryHidden, true);
      assert.equal(session.requests.length, 1);
      assert.equal(session.downloads.length, 0);
      writeEvidence('I-01.log', [...baseLines, `I-01 PASS busy state=${JSON.stringify(state)} requests=${session.requests.join(',')}`]);
    } finally {
      gate.resolve();
      await session.close();
    }
  }

  // I-02: release complete backup -> one handoff, live success, actions enabled.
  {
    const gate = deferred();
    const downloadPromise = { current: null as Promise<Download> | null };
    const session = await openPage(browser, { handler: async (route) => { await gate.promise; await route.continue(); } });
    try {
      await gotoExport(session.page);
      await session.page.getByTestId('ex-backup').click();
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('正在导出…'));
      downloadPromise.current = session.page.waitForEvent('download');
      gate.resolve();
      const download = await downloadPromise.current;
      const bytes = await downloadBytes(download);
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出完成'));
      const state = await observe(session.page);
      assert.equal(state.backup, '导出备份');
      assert.equal(state.anki, '导出 Anki CSV');
      assert.equal(state.backupDisabled, false);
      assert.equal(state.ankiDisabled, false);
      assert.equal(state.retryHidden, true);
      assert.match(String(state.status), /导出完成数据库副本和 JSON已生成。请在浏览器的下载记录中查看。/);
      assert.equal(session.downloads.length, 1);
      assert.match(download.suggestedFilename(), /^shixi-backup-\d{8}T\d{6}Z\.zip$/);
      assert.equal(bytes.subarray(0, 2).toString('ascii'), 'PK');
      const entries = unzipStore(bytes);
      assert.deepEqual([...entries.keys()], ['shixi.sqlite', 'shixi.json']);
      writeEvidence('I-02.log', [
        ...baseLines,
        `I-02 PASS first request URL=${session.requests.join(',')}, download=${download.suggestedFilename()}, bytes=${bytes.byteLength}, entries=${[...entries.keys()].join('+')}, state=${JSON.stringify(state)}`,
      ]);
    } finally {
      gate.resolve();
      await session.close();
    }
  }

  // I-03: reject request -> failure status, no download, Retry right aligned.
  {
    const session = await openPage(browser, { handler: async (route) => { await route.fulfill({ status: 500, json: { code: 'EXPORT_FAILED' } }); } });
    try {
      await gotoExport(session.page);
      await session.page.getByTestId('ex-backup').click();
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出失败'));
      const state = await observe(session.page);
      assert.equal(session.downloads.length, 0);
      assert.equal(state.retryHidden, false);
      assert.equal(state.retryVisible, true);
      assert.match(String(state.status), /导出失败数据库副本和 JSON未生成，可重试。/);
      const statusRect = state.statusRect as { x: number; y: number; w: number; h: number };
      const retryRect = state.retryRect as { x: number; y: number; w: number; h: number };
      assert.ok(retryRect.x > statusRect.x + statusRect.w - 1, 'retry right of status');
      assert.ok(Math.abs((retryRect.y + retryRect.h / 2) - (statusRect.y + statusRect.h / 2)) <= 3, 'retry vertically centered');
      writeEvidence('I-03.log', [...baseLines, `I-03 PASS no-download state=${JSON.stringify(state)}`]);
    } finally {
      await session.close();
    }
  }

  // I-04: Retry via Enter with response held -> busy -> success restores backup focus.
  {
    let calls = 0;
    const gate = deferred();
    const session = await openPage(browser, { handler: async (route) => {
      calls += 1;
      if (calls === 1) {
        await route.fulfill({ status: 500, json: { code: 'EXPORT_FAILED' } });
        return;
      }
      await gate.promise;
      await route.continue();
    } });
    try {
      await gotoExport(session.page);
      await session.page.getByTestId('ex-backup').click();
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出失败'));
      assert.equal((await observe(session.page)).active, 'ex-retry');
      await installFocusTrace(session.page);
      await session.page.keyboard.press('Enter');
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('正在导出…'));
      const busy = await observe(session.page);
      assert.ok((busy.focusTrace as { testid?: string; hidden?: boolean }[]).some((entry) => entry.testid === 'ex-retry' && entry.hidden === true), 'retry busy focus loss observed while hidden');
      assert.equal(busy.retryHidden, true);
      assert.equal(busy.backupDisabled, true);
      assert.equal(busy.ankiDisabled, true);
      assert.notEqual(busy.active, 'ex-backup');
      assert.notEqual(busy.active, 'ex-anki');
      assert.notEqual(busy.active, 'ex-retry');
      const downloadPromise = session.page.waitForEvent('download');
      gate.resolve();
      const download = await downloadPromise;
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出完成'));
      const done = await observe(session.page);
      assert.equal(done.active, 'ex-backup');
      assert.equal(session.downloads.length, 1);
      assert.match(download.suggestedFilename(), /^shixi-backup-\d{8}T\d{6}Z\.zip$/);
      assert.equal(calls, 2);
      writeEvidence('I-04.log', [...baseLines, `I-04 PASS retry-enter busy=${JSON.stringify(busy)} done=${JSON.stringify(done)} requests=${session.requests.length}`]);
    } finally {
      gate.resolve();
      await session.close();
    }
  }

  // I-05: touch CSV on 390 with response held -> csv-busy, both disabled.
  {
    const gate = deferred();
    const session = await openPage(browser, { width: 390, height: 844, hasTouch: true, handler: async (route) => { await gate.promise; await route.abort(); } });
    try {
      await gotoExport(session.page);
      await installFocusTrace(session.page);
      await session.page.getByTestId('ex-anki').focus();
      await session.page.getByTestId('ex-anki').tap();
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('正在导出…'));
      const state = await observe(session.page);
      assert.ok((state.focusTrace as { testid?: string; disabled?: boolean }[]).some((entry) => entry.testid === 'ex-anki' && entry.disabled === true), 'csv busy focus loss observed while disabled');
      assert.equal(state.backup, '导出备份');
      assert.equal(state.anki, '导出中…');
      assert.equal(state.backupDisabled, true);
      assert.equal(state.ankiDisabled, true);
      assert.equal(state.ankiBusy, 'true');
      assert.notEqual(state.backupBusy, 'true');
      assert.match(String(state.status), /正在导出…正在准备Anki CSV。/);
      assert.equal(state.retryHidden, true);
      assert.equal(session.requests.length, 1);
      assert.equal(session.downloads.length, 0);
      writeEvidence('I-05.log', [...baseLines, `I-05 PASS 390-touch busy=${JSON.stringify(state)} request=${session.requests[0]}`]);
    } finally {
      gate.resolve();
      await session.close();
    }
  }

  // I-06: deliver valid CSV on 390 -> one CSV handoff, no backup request.
  {
    const gate = deferred();
    const session = await openPage(browser, { width: 390, height: 844, hasTouch: true, handler: async (route) => { await gate.promise; await route.continue(); } });
    try {
      await gotoExport(session.page);
      await session.page.getByTestId('ex-anki').tap();
      const downloadPromise = session.page.waitForEvent('download');
      gate.resolve();
      const download = await downloadPromise;
      const bytes = await downloadBytes(download);
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出完成'));
      const state = await observe(session.page);
      assert.equal(session.downloads.length, 1);
      assert.match(download.suggestedFilename(), /^shixi-anki-\d{8}T\d{6}Z\.csv$/);
      assert.equal(session.requests.length, 1);
      assert.ok(session.requests[0].endsWith('/api/exports/csv'));
      assert.match(bytes.toString('utf8'), /^#separator:Comma\r\n#html:false\r\n#columns:Front,Back/);
      assert.match(String(state.status), /导出完成Anki CSV已生成。请在浏览器的下载记录中查看。/);
      writeEvidence('I-06.log', [...baseLines, `I-06 PASS 390 download=${download.suggestedFilename()} bytes=${bytes.byteLength} state=${JSON.stringify(state)}`]);
    } finally {
      gate.resolve();
      await session.close();
    }
  }

  // I-07: phone 390 CSV timeout -> CSV failure with Retry below/left and no download.
  {
    const gate = deferred();
    const session = await openPage(browser, { width: 390, height: 844, hasTouch: true, handler: async (route) => { await gate.promise; try { await route.abort(); } catch { /* aborted */ } } });
    try {
      await gotoExport(session.page);
      await session.page.clock.install();
      await installFocusTrace(session.page);
      await session.page.getByTestId('ex-anki').focus();
      await session.page.getByTestId('ex-anki').click();
      await session.page.getByTestId('ex-status').filter({ hasText: '正在导出…' }).waitFor({ state: 'visible' });
      await session.page.waitForFunction(() => document.activeElement === document.body);
      assert.equal(session.requests.length, 1);
      assert.ok(session.requests[0].endsWith('/api/exports/csv'));
      assert.match(String(await session.page.getByTestId('ex-status').textContent()), /正在准备Anki CSV。/);
      await session.page.clock.fastForward(65_100);
      await session.page.getByTestId('ex-status').filter({ hasText: '导出失败' }).waitFor({ state: 'visible' });
      await session.page.waitForFunction(() => (document.activeElement as HTMLElement | null)?.dataset?.testid === 'ex-retry');
      const state = await observe(session.page);
      assert.ok((state.focusTrace as { testid?: string; disabled?: boolean }[]).some((entry) => entry.testid === 'ex-anki' && entry.disabled === true), 'csv timeout busy focus loss observed while disabled');
      assert.equal(state.active, 'ex-retry');
      assert.equal(session.downloads.length, 0);
      assert.equal(state.retryVisible, true);
      assert.match(String(state.status), /导出失败Anki CSV未生成，可重试。/);
      const statusRect = state.statusRect as { x: number; y: number; w: number; h: number };
      const retryRect = state.retryRect as { x: number; y: number; w: number; h: number };
      assert.ok(retryRect.y >= statusRect.y + statusRect.h + 8, 'phone retry below status');
      assert.ok(retryRect.x <= statusRect.x + 1, 'phone retry left aligned');
      assert.equal(session.requests.length, 1);
      assert.ok(session.requests[0].endsWith('/api/exports/csv'));
      writeEvidence('I-07.log', [...baseLines, `I-07 PASS 390-csv-timeout request=${session.requests[0]} failed=${JSON.stringify(state)} downloads=${session.downloads.length}`]);
    } finally {
      gate.resolve();
      await session.close();
    }
  }

  // I-08: phone Retry via Tab + Space with held response -> csv-busy -> success restores CSV action.
  {
    let calls = 0;
    const gate = deferred();
    const session = await openPage(browser, { width: 390, height: 844, hasTouch: true, handler: async (route) => {
      calls += 1;
      if (calls === 1) {
        await route.fulfill({ status: 500, json: { code: 'EXPORT_FAILED' } });
        return;
      }
      await gate.promise;
      await route.continue();
    } });
    try {
      await gotoExport(session.page);
      await session.page.getByTestId('ex-anki').tap();
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出失败'));
      await session.page.getByTestId('ex-anki').focus();
      await session.page.keyboard.press('Tab');
      assert.equal((await observe(session.page)).active, 'ex-retry');
      await installFocusTrace(session.page);
      await session.page.keyboard.press('Space');
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('正在导出…'));
      const busy = await observe(session.page);
      assert.ok((busy.focusTrace as { testid?: string; hidden?: boolean }[]).some((entry) => entry.testid === 'ex-retry' && entry.hidden === true), 'phone retry busy focus loss observed while hidden');
      assert.equal(busy.anki, '导出中…');
      assert.equal(busy.backup, '导出备份');
      assert.equal(busy.retryHidden, true);
      assert.equal(busy.backupDisabled, true);
      assert.equal(busy.ankiDisabled, true);
      const downloadPromise = session.page.waitForEvent('download');
      gate.resolve();
      const download = await downloadPromise;
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出完成'));
      const done = await observe(session.page);
      assert.equal(done.active, 'ex-anki');
      assert.equal(session.downloads.length, 1);
      assert.match(download.suggestedFilename(), /^shixi-anki-\d{8}T\d{6}Z\.csv$/);
      assert.equal(calls, 2);
      writeEvidence('I-08.log', [...baseLines, `I-08 PASS phone-retry-tab-space busy=${JSON.stringify(busy)} done=${JSON.stringify(done)}`]);
    } finally {
      gate.resolve();
      await session.close();
    }
  }

  // I-09: busy lock, held-key repeat across settlement, failure retry repeat and double-click repeat.
  {
    const lines = [...baseLines];

    // rapid second activation / kind switch while busy produces no second request.
    {
      const gate = deferred();
      const session = await openPage(browser, { handler: async (route) => { await gate.promise; await route.continue(); } });
      try {
        await gotoExport(session.page);
        await session.page.getByTestId('ex-backup').click();
        await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('正在导出…'));
        await session.page.getByTestId('ex-anki').dispatchEvent('click');
        await session.page.getByTestId('ex-backup').dispatchEvent('click');
        await session.page.keyboard.press('Tab');
        await session.page.waitForTimeout(100);
        const busy = await observe(session.page);
        assert.equal(session.requests.length, 1);
        assert.equal(busy.backup, '导出中…');
        assert.match(String(busy.status), /正在导出…/);
        assert.equal(session.downloads.length, 0);
        const downloadPromise = session.page.waitForEvent('download');
        gate.resolve();
        const download = await downloadPromise;
        await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出完成'));
        assert.equal(session.downloads.length, 1);
        assert.match(download.suggestedFilename(), /^shixi-backup-/);
        lines.push(`I-09 PASS rapid-busy requests=${session.requests.length} busy=${JSON.stringify(busy)} download=${download.suggestedFilename()}`);
      } finally {
        gate.resolve();
        await session.close();
      }
    }

    // One held Enter across settlement must not start a second CSV; releasing and pressing again does.
    {
      let calls = 0;
      const session = await openPage(browser, { handler: async (route) => {
        calls += 1;
        const kind = route.request().url().endsWith('/csv') ? 'csv' : 'backup';
        await route.fulfill(signedExport(kind));
      } });
      try {
        await gotoExport(session.page);
        const anki = session.page.getByTestId('ex-anki');
        await anki.focus();
        await session.page.keyboard.down('Enter');
        await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出完成'));
        await waitUntil(() => session.downloads.length === 1, 'first held-enter download');
        const first = await observe(session.page);
        assert.equal(session.requests.length, 1);
        assert.equal(session.downloads.length, 1);
        assert.equal(first.active, 'ex-anki');
        await session.page.keyboard.down('Enter');
        await session.page.waitForTimeout(150);
        const held = await observe(session.page);
        assert.equal(session.requests.length, 1);
        assert.equal(session.downloads.length, 1);
        assert.equal(held.active, 'ex-anki');
        await session.page.keyboard.up('Enter');
        const secondDownload = session.page.waitForEvent('download');
        await session.page.keyboard.press('Enter');
        const download = await secondDownload;
        await session.page.waitForTimeout(80);
        const released = await observe(session.page);
        assert.equal(session.requests.length, 2);
        assert.equal(session.downloads.length, 2);
        assert.match(download.suggestedFilename(), /^shixi-anki-/);
        assert.equal(released.active, 'ex-anki');
        lines.push(`I-09 PASS held-enter-success calls=${calls} requests=${session.requests.join(',')} firstDoneActive=${String(first.active)} heldActive=${String(held.active)} downloads=${session.downloads.length} freshDownload=${download.suggestedFilename()}`);
      } finally {
        await session.page.keyboard.up('Enter').catch(() => {});
        await session.close();
      }
    }

    // Held Enter repeat while failure focus rests on Retry must not self-retry.
    {
      let calls = 0;
      const session = await openPage(browser, { handler: async (route) => {
        calls += 1;
        if (calls === 1) {
          await route.fulfill({ status: 500, json: { code: 'EXPORT_FAILED' } });
          return;
        }
        const kind = route.request().url().endsWith('/csv') ? 'csv' : 'backup';
        await route.fulfill(signedExport(kind));
      } });
      try {
        await gotoExport(session.page);
        const anki = session.page.getByTestId('ex-anki');
        await anki.focus();
        await session.page.keyboard.down('Enter');
        await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出失败'));
        const failed = await observe(session.page);
        assert.equal(calls, 1);
        assert.equal(session.downloads.length, 0);
        assert.equal(failed.retryVisible, true);
        assert.equal(failed.active, 'ex-retry');
        await session.page.keyboard.down('Enter');
        await session.page.waitForTimeout(150);
        const held = await observe(session.page);
        assert.equal(calls, 1);
        assert.equal(session.downloads.length, 0);
        assert.equal(held.active, 'ex-retry');
        await session.page.keyboard.up('Enter');
        const downloadPromise = session.page.waitForEvent('download');
        await session.page.keyboard.press('Enter');
        const download = await downloadPromise;
        await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出完成'));
        assert.equal(calls, 2);
        assert.equal(session.downloads.length, 1);
        assert.match(download.suggestedFilename(), /^shixi-anki-/);
        lines.push(`I-09 PASS held-enter-fail-retry failedActive=${String(failed.active)} heldActive=${String(held.active)} calls=${calls} downloads=${session.downloads.length} freshDownload=${download.suggestedFilename()}`);
      } finally {
        await session.page.keyboard.up('Enter').catch(() => {});
        await session.close();
      }
    }

    // Double-click 130 ms with a settled first response produces one download; a later explicit click works.
    {
      let calls = 0;
      const session = await openPage(browser, { handler: async (route) => {
        calls += 1;
        const kind = route.request().url().endsWith('/csv') ? 'csv' : 'backup';
        await route.fulfill(signedExport(kind));
      } });
      try {
        await gotoExport(session.page);
        await session.page.evaluate(() => {
          const store = window as typeof window & { __clickLog?: Record<string, unknown>[] };
          store.__clickLog = [];
          document.addEventListener('click', (event) => {
            const target = event.target as HTMLElement | null;
            if (!target?.dataset?.testid?.startsWith('ex-')) return;
            store.__clickLog!.push({
              testid: target.dataset.testid,
              detail: event.detail,
              status: document.querySelector('[data-testid="ex-status"]')?.textContent ?? '',
            });
          }, true);
        });
        const anki = session.page.getByTestId('ex-anki');
        const downloadPromise = session.page.waitForEvent('download');
        await anki.dblclick({ delay: 130 });
        const download = await downloadPromise;
        await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出完成'));
        await session.page.waitForTimeout(100);
        const clickLog = await session.page.evaluate(() => (window as typeof window & { __clickLog?: Record<string, unknown>[] }).__clickLog ?? []) as { detail?: number; status?: string; testid?: string }[];
        const doubleClick = clickLog.find((entry) => entry.detail === 2);
        assert.ok(doubleClick, 'second double-click event observed');
        assert.match(String(doubleClick?.status), /导出完成/, 'second click arrived after settlement');
        assert.equal(calls, 1);
        assert.equal(session.downloads.length, 1);
        assert.match(download.suggestedFilename(), /^shixi-anki-/);
        await session.page.waitForTimeout(650);
        const secondDownload = session.page.waitForEvent('download');
        await anki.click();
        const second = await secondDownload;
        await session.page.waitForTimeout(80);
        assert.equal(calls, 2);
        assert.equal(session.downloads.length, 2);
        assert.match(second.suggestedFilename(), /^shixi-anki-/);
        lines.push(`I-09 PASS dblclick-130ms clicks=${JSON.stringify(clickLog)} calls=${calls} downloads=${session.downloads.length} second=${second.suggestedFilename()}`);
      } finally {
        await session.close();
      }
    }

    writeEvidence('I-09.log', lines);
  }

  // I-10: phone 390 CSV busy, leave and return; stale CSV downloads nothing and new CSV works.
  {
    let calls = 0;
    const gate = deferred();
    const session = await openPage(browser, { width: 390, height: 844, hasTouch: true, handler: async (route) => {
      calls += 1;
      if (calls === 1) {
        await gate.promise;
        try { await route.fulfill(signedExport('csv')); } catch { /* old request aborted */ }
        return;
      }
      await route.continue();
    } });
    try {
      await gotoExport(session.page);
      await session.page.getByTestId('ex-anki').tap();
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('正在准备Anki CSV。'));
      assert.equal(session.requests.length, 1);
      assert.ok(session.requests[0].endsWith('/api/exports/csv'));
      assert.equal(session.downloads.length, 0);
      await session.page.locator('[data-testid="sh-nav-item"][data-target="today"]').click();
      await session.page.waitForURL(`${options.url}/`);
      await session.page.locator('[data-testid="sh-nav-item"][data-target="settings"]').click();
      await session.page.waitForURL(`${options.url}/settings`);
      await session.page.getByTestId('ex-section').waitFor({ state: 'visible' });
      const clean = await observe(session.page);
      assert.equal(clean.statusHidden, true);
      assert.equal(clean.retryHidden, true);
      assert.equal(clean.backupDisabled, false);
      assert.equal(clean.ankiDisabled, false);
      gate.resolve();
      await session.page.waitForTimeout(300);
      assert.equal(session.downloads.length, 0);
      assert.equal((await observe(session.page)).statusHidden, true);
      const downloadPromise = session.page.waitForEvent('download');
      await session.page.getByTestId('ex-anki').tap();
      const download = await downloadPromise;
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出完成'));
      assert.equal(session.downloads.length, 1);
      assert.match(download.suggestedFilename(), /^shixi-anki-/);
      assert.equal(session.requests.length, 2);
      assert.ok(session.requests.every((url) => url.endsWith('/api/exports/csv')));
      writeEvidence('I-10.log', [...baseLines, `I-10 PASS phone390-csv staleRequest=${session.requests[0]} newRequest=${session.requests[1]} clean=${JSON.stringify(clean)} staleDownloads=0 freshDownload=${download.suggestedFilename()} requests=${calls}`]);
    } finally {
      gate.resolve();
      await session.close();
    }
  }

  // I-11: CSV fail then tap backup with invalid length -> old retry clears, backup fail, Retry targets backup only.
  {
    let mode: 'csvFail' | 'badBackup' | 'real' = 'csvFail';
    const session = await openPage(browser, { width: 390, height: 844, hasTouch: true, handler: async (route) => {
      if (route.request().url().endsWith('/csv') && mode === 'csvFail') {
        await route.fulfill({ status: 500, json: { code: 'EXPORT_FAILED' } });
        return;
      }
      if (mode === 'badBackup') {
        const good = signedExport('backup', Buffer.from('PK\u0003\u0004 bad length payload'));
        await route.fulfill({ ...good, headers: { ...good.headers, 'X-Shixi-Bytes': '999' } });
        return;
      }
      await route.continue();
    } });
    try {
      await gotoExport(session.page);
      await session.page.getByTestId('ex-anki').tap();
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('Anki CSV未生成，可重试。'));
      assert.equal((await observe(session.page)).retryVisible, true);
      mode = 'badBackup';
      await session.page.getByTestId('ex-backup').tap();
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('数据库副本和 JSON未生成，可重试。'));
      let state = await observe(session.page);
      assert.equal(session.downloads.length, 0);
      assert.equal(state.retryVisible, true);
      assert.match(String(state.status), /导出失败数据库副本和 JSON未生成，可重试。/);
      assert.equal(state.anki, '导出 Anki CSV');
      mode = 'real';
      const downloadPromise = session.page.waitForEvent('download');
      await session.page.getByTestId('ex-retry').tap();
      const download = await downloadPromise;
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出完成'));
      state = await observe(session.page);
      assert.equal(session.downloads.length, 1);
      assert.match(download.suggestedFilename(), /^shixi-backup-/);
      assert.match(String(state.status), /数据库副本和 JSON已生成。/);
      writeEvidence('I-11.log', [...baseLines, `I-11 PASS csv-fail-then-backup-invalid state=${JSON.stringify(state)} download=${download.suggestedFilename()}`]);
    } finally {
      await session.close();
    }
  }

  // I-12: starting from backup-done, CSV focus counterexamples (Tab, blank click, moved-then-body success/failure).
  {
    const lines = [...baseLines];

    // Tab while CSV busy keeps the deliberate move; success does not pull focus back.
    {
      const gate = deferred();
      const session = await openPage(browser, { handler: async (route) => {
        const kind = route.request().url().endsWith('/csv') ? 'csv' : 'backup';
        if (kind === 'backup') {
          await route.fulfill(signedExport('backup'));
          return;
        }
        await gate.promise;
        await route.fulfill(signedExport('csv'));
      } });
      try {
        await gotoExport(session.page);
        const backupDownload = session.page.waitForEvent('download');
        await session.page.getByTestId('ex-backup').click();
        await backupDownload;
        await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('数据库副本和 JSON已生成'));
        const start = await observe(session.page);
        assert.equal(session.downloads.length, 1);
        await session.page.getByTestId('ex-anki').focus();
        await session.page.keyboard.down('Space');
        await session.page.keyboard.up('Space');
        await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('正在准备Anki CSV。'));
        await session.page.keyboard.press('Tab');
        const moved = await observe(session.page);
        assert.equal(moved.active, 'st-reset');
        const downloadPromise = session.page.waitForEvent('download');
        gate.resolve();
        const download = await downloadPromise;
        await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('Anki CSV已生成'));
        const after = await observe(session.page);
        assert.equal(after.active, 'st-reset');
        assert.equal(session.downloads.length, 2);
        assert.match(download.suggestedFilename(), /^shixi-anki-/);
        assert.ok(session.requests[0]?.endsWith('/backup'));
        assert.ok(session.requests[1]?.endsWith('/csv'));
        lines.push(`I-12 PASS tab-from-backup-done start=${JSON.stringify({ status: start.status, active: start.active })} movedActive=${String(moved.active)} afterActive=${String(after.active)} requests=${session.requests.join(',')} downloads=${session.downloads.map((item) => item.suggestedFilename()).join(',')}`);
      } finally {
        gate.resolve();
        await session.close();
      }
    }

    // Keyboard CSV activation from backup-done then click a blank non-focusable area; success keeps body.
    {
      const gate2 = deferred();
      const session2 = await openPage(browser, { handler: async (route) => {
        const kind = route.request().url().endsWith('/csv') ? 'csv' : 'backup';
        if (kind === 'backup') {
          await route.fulfill(signedExport('backup'));
          return;
        }
        await gate2.promise;
        await route.fulfill(signedExport('csv'));
      } });
      try {
        await gotoExport(session2.page);
        const backupDownload2 = session2.page.waitForEvent('download');
        await session2.page.getByTestId('ex-backup').click();
        await backupDownload2;
        await session2.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('数据库副本和 JSON已生成'));
        await session2.page.getByTestId('ex-anki').focus();
        await session2.page.keyboard.press('Enter');
        await session2.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('正在准备Anki CSV。'));
        await session2.page.getByTestId('ex-privacy').click();
        const before = await observe(session2.page);
        assert.equal(before.active, 'BODY');
        const downloadPromise = session2.page.waitForEvent('download');
        gate2.resolve();
        const download = await downloadPromise;
        await session2.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('Anki CSV已生成'));
        const afterBlank = await observe(session2.page);
        assert.equal(afterBlank.active, 'BODY');
        assert.equal(session2.downloads.length, 2);
        assert.match(download.suggestedFilename(), /^shixi-anki-/);
        assert.deepEqual(session2.requests.map((url) => url.split('/').pop()), ['backup', 'csv']);
        lines.push(`I-12 PASS blank-click-success activeBefore=${String(before.active)} activeAfter=${String(afterBlank.active)} requests=${session2.requests.join(',')} downloads=${session2.downloads.length} freshDownload=${download.suggestedFilename()}`);
      } finally {
        gate2.resolve();
        await session2.close();
      }
    }

    // Move focus then fall back to body; CSV failure preserves body and does not focus Retry.
    {
      const gate3 = deferred();
      const session3 = await openPage(browser, { handler: async (route) => {
        const kind = route.request().url().endsWith('/csv') ? 'csv' : 'backup';
        if (kind === 'backup') {
          await route.fulfill(signedExport('backup'));
          return;
        }
        await gate3.promise;
        await route.fulfill({ status: 500, json: { code: 'EXPORT_FAILED' } });
      } });
      try {
        await gotoExport(session3.page);
        const backupDownload3 = session3.page.waitForEvent('download');
        await session3.page.getByTestId('ex-backup').click();
        await backupDownload3;
        await session3.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('数据库副本和 JSON已生成'));
        await session3.page.getByTestId('ex-anki').focus();
        await session3.page.keyboard.press('Enter');
        await session3.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('正在准备Anki CSV。'));
        await session3.page.keyboard.press('Tab');
        const moved = await observe(session3.page);
        assert.equal(moved.active, 'st-reset');
        await session3.page.getByTestId('ex-privacy').click();
        const bodyBefore = await observe(session3.page);
        assert.equal(bodyBefore.active, 'BODY');
        gate3.resolve();
        await session3.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('Anki CSV未生成，可重试。'));
        const failed = await observe(session3.page);
        assert.equal(failed.retryVisible, true);
        assert.equal(failed.active, 'BODY');
        assert.equal(session3.downloads.length, 1);
        assert.match(session3.downloads[0].suggestedFilename(), /^shixi-backup-/);
        assert.deepEqual(session3.requests.map((url) => url.split('/').pop()), ['backup', 'csv']);
        lines.push(`I-12 PASS moved-then-body-failure movedActive=${String(moved.active)} bodyBefore=${String(bodyBefore.active)} failedActive=${String(failed.active)} retryVisible=true requests=${session3.requests.join(',')} downloads=${session3.downloads.length}`);
      } finally {
        gate3.resolve();
        await session3.close();
      }
    }

    writeEvidence('I-12.log', lines);
  }

  // I-13: phone Retry repeated failure -> hidden/not focusable busy, focus returns to visible Retry.
  {
    let calls = 0;
    const session = await openPage(browser, { width: 390, height: 844, hasTouch: true, handler: async (route) => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 30));
      await route.fulfill({ status: 500, json: { code: 'EXPORT_FAILED' } });
    } });
    try {
      await gotoExport(session.page);
      await session.page.getByTestId('ex-backup').tap();
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出失败'));
      assert.equal((await observe(session.page)).active, 'ex-retry');
      await installFocusTrace(session.page);
      await session.page.keyboard.press('Enter');
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('正在导出…'));
      const busy = await observe(session.page);
      assert.ok((busy.focusTrace as { testid?: string; hidden?: boolean }[]).some((entry) => entry.testid === 'ex-retry' && entry.hidden === true), 'retry busy focus loss observed while hidden');
      assert.equal(busy.retryHidden, true);
      await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出失败'));
      const failedAgain = await observe(session.page);
      assert.equal(failedAgain.retryVisible, true);
      assert.equal(failedAgain.active, 'ex-retry');
      assert.equal(session.downloads.length, 0);
      assert.equal(calls, 2);
      writeEvidence('I-13.log', [...baseLines, `I-13 PASS repeated-failure busy=${JSON.stringify(busy)} failedAgain=${JSON.stringify(failedAgain)} calls=${calls}`]);
    } finally {
      await session.close();
    }
  }

  // I-14: real committed WAL fixture export via real server + SQLite/JSON verification.
  {
    assert(options.db, 'I-14 needs --db isolated database path');
    const marker = `wal-evidence-${Date.now()}`;
    const writer = new Database(options.db);
    writer.pragma('wal_autocheckpoint = 0');
    try {
      writer.prepare(
        `INSERT INTO sources (id, deck_id, kind, title, url, file_name, material, status, fail_reason, progress, page, pages, options, created_at)
         VALUES (?, NULL, 'web', ?, ?, NULL, 'qa', 'ready', NULL, 100, NULL, NULL, '{"deck":"auto"}', '2026-12-17T00:00:00.000Z')`,
      ).run(`${marker}-src`, `${marker}-title`, `https://example.test/wal?access=${marker}`);
      writer.prepare(
        `INSERT INTO cards (id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind, quote,
          quote_before, quote_after, quote_verified, where_kind, where_n, where_title, where_page, status, created_at,
          adopted_at, paused_at, deleted_at)
         VALUES (?, ?, NULL, 1, ?, ?, '[]', '', '[]', 1, 'qa', '', '', '', 0, 'section', NULL, NULL, NULL,
          'adopted', '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z', NULL, NULL)`,
      ).run(`${marker}-card`, `${marker}-src`, `${marker}-question`, `${marker}-answer`);
      writer.prepare(
        `INSERT INTO reviews (id, card_id, rating, reviewed_at) VALUES (?, ?, 3, '2026-12-17T00:00:00.000Z')`,
      ).run(`${marker}-rev`, `${marker}-card`);
      const mainBytes = readFileSync(options.db);
      const walBytes = readFileSync(`${options.db}-wal`);
      assert.equal(mainBytes.includes(Buffer.from(marker)), false, 'marker only in WAL before backup');
      assert.equal(walBytes.includes(Buffer.from(marker)), true, 'marker present in committed WAL');
      const session = await openPage(browser);
      try {
        await gotoExport(session.page);
        const downloadPromise = session.page.waitForEvent('download');
        await session.page.getByTestId('ex-backup').click();
        const download = await downloadPromise;
        const bytes = await downloadBytes(download);
        await session.page.waitForFunction(() => document.querySelector('[data-testid="ex-status"]')?.textContent?.includes('导出完成'));
        const entries = unzipStore(bytes);
        const json = JSON.parse((entries.get('shixi.json') as Buffer).toString('utf8')) as {
          sources: { id: string; url: string }[];
          cards: { id: string; q: string; one: string }[];
          reviews: { id: string; card_id: string }[];
        };
        assert.ok(json.sources.some((source) => source.id === `${marker}-src` && source.url.includes(marker)));
        assert.ok(json.cards.some((card) => card.id === `${marker}-card` && card.q === `${marker}-question` && card.one === `${marker}-answer`));
        assert.ok(json.reviews.some((review) => review.id === `${marker}-rev` && review.card_id === `${marker}-card`));
        const dir = mkdtempSync(join(tmpdir(), 'shixi-evidence-wal-'));
        try {
          const snapshotPath = join(dir, 'shixi.sqlite');
          writeFileSync(snapshotPath, entries.get('shixi.sqlite') as Buffer);
          const snapshot = new Database(snapshotPath, { readonly: true, fileMustExist: true });
          try {
            assert.deepEqual(snapshot.pragma('integrity_check'), [{ integrity_check: 'ok' }]);
            assert.deepEqual(snapshot.pragma('foreign_key_check'), []);
            assert.equal((snapshot.prepare('SELECT count(*) AS c FROM cards WHERE id = ?').get(`${marker}-card`) as { c: number }).c, 1);
          } finally {
            snapshot.close();
          }
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
        writeEvidence('I-14.log', [
          ...baseLines,
          `I-14 PASS WAL-main-before-bytes=${mainBytes.byteLength} wal-bytes=${walBytes.byteLength} marker-in-wal=true download=${download.suggestedFilename()} zip-bytes=${bytes.byteLength} snapshot-integrity=ok fk=empty json-relations=ok`,
        ]);
      } finally {
        await session.close();
      }
    } finally {
      writer.close();
    }
  }

  // runtime + accessibility summary evidence.
  {
    const session = await openPage(browser);
    try {
      await gotoExport(session.page);
      const facts = await session.page.evaluate(() => {
        const text = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.textContent ?? '';
        const el = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        const status = el('ex-status');
        const retry = el('ex-retry');
        return {
          sectionLabel: text('ex-title'),
          statusRole: status?.getAttribute('role'),
          ariaLive: status?.getAttribute('aria-live'),
          ariaAtomic: status?.getAttribute('aria-atomic'),
          retryTag: retry?.tagName,
          retryHidden: retry?.hasAttribute('hidden'),
          retryText: retry?.textContent,
          backupTag: el('ex-backup')?.tagName,
          ankiTag: el('ex-anki')?.tagName,
          backupLabel: text('ex-backup'),
          ankiLabel: text('ex-anki'),
          privacy: text('ex-privacy'),
        };
      });
      writeEvidence('runtime-browser.log', [
        ...baseLines,
        `runtime PASS browser=${browser.browserType().name()} ${version} platform=${process.platform} arch=${process.arch} node=${process.version} viewport=1280x900 DPR=2 URL=${options.url}`,
        `DOM ex-testids=${await session.page.evaluate(() => document.querySelectorAll('[data-testid^="ex-"]').length)} sectionVisible=true statusHidden=${(await observe(session.page)).statusHidden}`,
      ]);
      writeEvidence('accessibility.log', [
        ...baseLines,
        `accessibility PASS aria=${JSON.stringify(facts)}`,
        'keyboard: I-04 I-08 I-12 I-13 exercised Tab/Space/Enter, Retry hidden outside failure, disabled controls skipped, focus recovery positive/counterexample cases passed.',
      ]);
    } finally {
      await session.close();
    }
  }
}

async function measureSuite(browser: Browser): Promise<void> {
  const lines = [`environment: ${process.platform} ${process.arch}, Node ${process.version}, Chrome ${browser.version()}, DPR 2, URL ${options.url}`];
  const targets = [
    { width: 1041, scale: 1.25 },
    { width: 1100, scale: 1.25 },
    { width: 320, scale: 1 },
    { width: 320, scale: 1.25 },
  ];
  for (const target of targets) {
    const context = await browser.newContext({
      viewport: { width: target.width, height: 900 },
      deviceScaleFactor: 2,
      reducedMotion: 'reduce',
    });
    await context.addInitScript('globalThis.__name = (target) => target;');
    const page = await context.newPage();
    try {
      await page.goto(`${options.url}/dev/frames?state=settings-default&scale=${target.scale}`);
      await page.getByTestId('ex-section').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      const measurement = await page.evaluate(() => {
        const lineRects = (el: Element | null) => {
          if (!el) return [];
          const range = document.createRange();
          range.selectNodeContents(el);
          return Array.from(range.getClientRects()).map((rect) => ({
            x: +rect.x.toFixed(2), y: +rect.y.toFixed(2), w: +rect.width.toFixed(2), h: +rect.height.toFixed(2),
            right: +rect.right.toFixed(2), bottom: +rect.bottom.toFixed(2),
          }));
        };
        const box = (el: Element | null) => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2), right: +r.right.toFixed(2), bottom: +r.bottom.toFixed(2) };
        };
        const title = document.querySelector('[data-testid="ex-title"]');
        const label = document.querySelector('[data-testid="ex-backup-title"]');
        const titleRects = lineRects(title);
        const labelRects = lineRects(label);
        const intersects = (a: { x: number; y: number; right: number; bottom: number }, b: { x: number; y: number; right: number; bottom: number }) => (
          a.x < b.right - 0.5 && b.x < a.right - 0.5 && a.y < b.bottom - 0.5 && b.y < a.bottom - 0.5
        );
        const overlaps = titleRects.some((a) => labelRects.some((b) => intersects(a, b)));
        const titleEl = title as HTMLElement | null;
        const titleBox = box(title);
        const titleStyle = title ? getComputedStyle(title) : null;
        const clipped = !titleEl || !titleBox
          ? true
          : titleEl.scrollWidth > titleEl.clientWidth + 1
            || titleEl.scrollHeight > titleEl.clientHeight + 2
            || ((titleStyle?.overflowX === 'hidden' || titleStyle?.overflowY === 'hidden'
              || titleStyle?.overflowX === 'clip' || titleStyle?.overflowY === 'clip')
              && titleRects.some((r) => r.x < titleBox.x - 1 || r.right > titleBox.right + 1))
            || titleRects.some((r) => r.x < titleBox.x - 1 || r.right > titleBox.right + 1 || r.y < titleBox.y - 2 || r.bottom > titleBox.bottom + 2);
        const style = title ? getComputedStyle(title) : null;
        const section = document.querySelector('[data-testid="ex-section"]');
        const sectionBox = box(section);
        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          titleRects,
          labelRects,
          overlaps,
          clipped,
          titleBox,
          labelBox: box(label),
          sectionBox,
          titleFontSize: style?.fontSize,
          titleFontWeight: style?.fontWeight,
          titleWhiteSpace: style?.whiteSpace,
          titleLines: titleRects.length,
          labelLines: labelRects.length,
        };
      });
      assert.equal(measurement.overlaps, false, `${target.width}@${target.scale} title overlaps label`);
      assert.equal(measurement.clipped, false, `${target.width}@${target.scale} title clipped`);
      assert.ok(measurement.horizontalOverflow <= 0, `${target.width}@${target.scale} horizontal overflow`);
      assert.ok(measurement.labelLines === 1, `${target.width}@${target.scale} label single line`);
      assert.equal((measurement.titleBox as { w: number }).w > 0, true);
      lines.push(`PASS width=${target.width} scale=${target.scale} overflow=${measurement.horizontalOverflow} titleLines=${measurement.titleLines} labelLines=${measurement.labelLines} overlaps=false clipped=false titleRects=${JSON.stringify(measurement.titleRects)} labelRects=${JSON.stringify(measurement.labelRects)} titleBox=${JSON.stringify(measurement.titleBox)} labelBox=${JSON.stringify(measurement.labelBox)} sectionBox=${JSON.stringify(measurement.sectionBox)} font=${measurement.titleFontSize}/${measurement.titleFontWeight} ws=${measurement.titleWhiteSpace}`);
    } finally {
      await context.close();
    }
  }
  writeEvidence('layout-measure.log', lines);
}

async function addressSuite(browser: Browser): Promise<void> {
  const lines = [`environment: ${process.platform} ${process.arch}, Node ${process.version}, Chrome ${browser.version()}, DPR 2, URL ${options.url}, label ${options.label}`];
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
  await context.addInitScript('globalThis.__name = (target) => target;');
  const page = await context.newPage();
  try {
    for (const kind of ['backup', 'csv'] as const) {
      await page.goto(`${options.url}/settings`);
      await page.getByTestId('ex-section').waitFor({ state: 'visible' });
      const downloadPromise = page.waitForEvent('download');
      const responsePromise = page.waitForResponse((response) => response.url().endsWith(`/api/exports/${kind}`) && response.request().method() === 'POST');
      await page.getByTestId(kind === 'backup' ? 'ex-backup' : 'ex-anki').click();
      const [download, response] = await Promise.all([downloadPromise, responsePromise]);
      const bytes = await downloadBytes(download);
      const serverAddr = await response.serverAddr();
      const headers = response.headers();
      assert.equal(response.status(), 200);
      assert.equal(headers['content-type'], kind === 'backup' ? 'application/zip' : 'text/csv; charset=utf-8');
      assert.equal(headers['x-shixi-bytes'], String(bytes.byteLength));
      assert.equal(headers['x-shixi-sha256'], createHash('sha256').update(bytes).digest('hex'));
      assert.equal(headers['x-content-type-options'], 'nosniff');
      assert.equal(headers['cache-control'], 'private, no-store, no-transform');
      assert.ok(serverAddr, 'serverAddr available');
      const peer = serverAddr as { ipAddress: string; port: number };
      assert.equal(peer.ipAddress, '127.0.0.1', 'actual IPv4 peer');
      lines.push(`PASS ${options.label} ${kind} url=${response.url()} status=${response.status()} serverAddr=${peer.ipAddress}:${peer.port} filename=${download.suggestedFilename()} bytes=${bytes.byteLength} sha256=${headers['x-shixi-sha256']} contentType=${headers['content-type']} cache=${headers['cache-control']}`);
    }
  } finally {
    await context.close();
  }
  writeEvidence(`listener-${options.label}.log`, lines);
}

const browser = await chromium.launch({ channel: 'chrome' });
try {
  if (options.suite === 'measure') await measureSuite(browser);
  else if (options.suite === 'address') await addressSuite(browser);
  else await interactionsSuite(browser);
  console.log(`evidence ${options.suite} complete -> ${EVIDENCE}`);
} finally {
  await browser.close();
}
