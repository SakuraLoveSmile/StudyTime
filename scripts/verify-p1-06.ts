import fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser } from 'playwright';
import { t } from '@/copy/zh-CN';
import { openDatabase } from '@/lib/db/client';
import {
  createSource,
  finishRun,
  getLatestRun,
  getSource,
  startRun,
} from '@/lib/db/repo';
import { FakeModelClient } from '@/lib/distill/client';
import { hasImportJob } from '@/lib/distill/jobs';
import { executePipeline, type PipelineInput } from '@/lib/distill/pipeline';
import { startBrowserAttempt } from '@/lib/distill/browser-attempt';
import {
  BROWSER_RENDER_TIMEOUT_MS,
  BrowserRenderError,
  isChallengeOrLoginPage,
  renderPageWithBrowser,
  type BrowserLauncher,
} from '@/lib/ingest/browser-render';
import { FETCH_TIMEOUT_MS } from '@/lib/ingest/fetch';
import { getImportView } from '@/lib/view/live-import';

/**
 * P1-06 real-headless-browser verification. Runs only local node:http sample
 * pages and a temporary SQLite database; never opens data/ or the external web.
 * Usage: npx tsx scripts/verify-p1-06.ts
 */

const outDir = path.join(process.cwd(), 'artifacts', 'p1-06');
fs.mkdirSync(outDir, { recursive: true });
const logLines: string[] = [];
const checks: { id: string; name: string; ok: boolean; detail: string }[] = [];

function log(line: string) {
  logLines.push(line);
  console.log(line);
}

function summarizeDetail(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

async function check(id: string, name: string, fn: () => Promise<void>) {
  const started = Date.now();
  try {
    await fn();
    checks.push({ id, name, ok: true, detail: `${Date.now() - started}ms` });
    log(`PASS ${id} ${name}`);
  } catch (error) {
    checks.push({ id, name, ok: false, detail: summarizeDetail(error) });
    log(`FAIL ${id} ${name}: ${summarizeDetail(error)}`);
  }
}

const longParagraph = '这是一段用于验证浏览器渲染提取与后续流程的中文正文，内容足够长，能够超过两百个非空白字符的判断门槛。'
  + '正文会进入分类、萃取、引用校验与课程页生成步骤，所有模型调用都使用仓库中的假客户端样例，不访问外网。'
  + '继续补充页面正文，覆盖章节切分与卡片生成过程，确保成功后产出待审草稿。'
  + '再补充一段说明：浏览器尝试成功后按照实际步骤记录日志，后续失败按实际出错步骤报告。';
const articleBody = `<article><h1>脚本样例文章</h1><h2>第一节</h2><p>${longParagraph}</p>
  <h2>第二节</h2><p>${longParagraph}</p></article>`;
const scriptPage = `<html><head><title>脚本样例</title></head><body><div id="app">Loading</div>
  <script>window.addEventListener('load', () => { document.getElementById('app').innerHTML = ${JSON.stringify(articleBody)}; });</script></body></html>`;
const thinHtml = '<html><head><title>短文</title></head><body><article><p>只有几个字</p></article></body></html>';
const challengeHtml = '<html><head><title>Just a moment...</title></head><body>Checking your browser before accessing.</body></html>';
const loginWallHtml = '<html><head><title>登录</title></head><body><form><input type="password"><button>登录</button></form></body></html>';

async function main() {
  log(`P1-06 verify start ${new Date().toISOString()}`);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-verify-p1-06-'));
  const db = openDatabase(path.join(tempDir, 'verify.db'));
  const requests: { path: string; cookie: string | undefined; browser: boolean }[] = [];
  let server: Server | undefined;
  let base = '';

  try {
    const activeServer = createServer((req, res) => {
      const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      const browserRequest = req.headers['sec-fetch-mode'] === 'navigate';
      requests.push({ path: pathname, cookie: req.headers.cookie, browser: browserRequest });
      if (pathname === '/script') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(scriptPage);
        return;
      }
      if (pathname === '/cross') {
        if (browserRequest) {
          res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' });
          res.end(loginWallHtml);
        } else {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end(thinHtml);
        }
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
      if (pathname === '/login403') {
        res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' });
        res.end(loginWallHtml);
        return;
      }
      if (pathname === '/set-cookie') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'server=secret; Path=/' });
        res.end(`<html><head><title>Cookie 样例</title></head><body><div id="app"></div>
          <script>document.cookie = 'client=secret; path=/'; localStorage.setItem('token', 'secret');
            document.getElementById('app').innerHTML = ${JSON.stringify(articleBody)};</script></body></html>`);
        return;
      }
      if (pathname === '/probe') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(`<html><head><title>探针</title></head><body><div id="out"></div>
          <script>document.getElementById('out').textContent = 'cookie=' + (document.cookie || 'none') + ';storage=' + (localStorage.getItem('token') || 'none');</script></body></html>`);
        return;
      }
      if (pathname === '/slow') {
        const timer = setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
            res.end('<html><body>late</body></html>');
          }
        }, 5_000);
        res.on('close', () => clearTimeout(timer));
        return;
      }
      res.writeHead(404).end('not found');
    });
    server = activeServer;
    await new Promise<void>((resolve) => activeServer.listen(0, '127.0.0.1', resolve));
    const address = activeServer.address();
    if (!address || typeof address === 'string') throw new Error('server address missing');
    base = `http://127.0.0.1:${address.port}`;

    const launched: Browser[] = [];
    const trackedLaunch: BrowserLauncher = async (options) => {
      const browser = await chromium.launch({ headless: true, timeout: options.timeout });
      launched.push(browser);
      return browser;
    };
    const model = () => new FakeModelClient({
      fixtureDir: 'test/fixtures/model',
      classifyFixture: 'classify-article',
      distillFixture: 'distill-article',
    });
    const inputFor = (url: string): PipelineInput => ({
      mode: 'link', url, deckId: null, kind: 'auto', size: 'standard',
    });

    async function ordinaryFailure(pathname: string) {
      const url = `${base}${pathname}`;
      const source = createSource({
        kind: 'web', title: url, url, status: 'running',
        options: { deck: 'auto', kind: 'auto', size: 'standard' },
      }, db);
      const run = startRun(source.id, db);
      await executePipeline(source.id, run.id, inputFor(url), { db, client: model() });
      return { source: getSource(source.id, db)!, run: getLatestRun(source.id, db)! };
    }

    async function waitForPhase(sourceId: string, phase: 'error' | 'review') {
      for (let i = 0; i < 800; i += 1) {
        if (!hasImportJob(sourceId) && getImportView(sourceId, db).phase === phase) return getImportView(sourceId, db);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(`timed out waiting for ${phase}`);
    }

    await check('P106-01', 'real headless Chromium executes the local script page', async () => {
      const before = launched.length;
      const rendered = await renderPageWithBrowser(`${base}/script`, { launch: trackedLaunch, timeoutMs: 15_000 });
      if (rendered.status !== 200) throw new Error(`status ${rendered.status}`);
      if (!rendered.html.includes('脚本样例文章') || !rendered.html.includes('浏览器渲染提取')) {
        throw new Error('rendered html missing script output');
      }
      if (launched.length !== before + 1) throw new Error('expected one browser launch');
      if (launched.at(-1)!.isConnected()) throw new Error('browser still connected after render');
      if (requests.at(-1)!.cookie !== undefined) throw new Error('unexpected cookie on browser request');
    });

    await check('P106-01', 'clicking once extracts and continues to drafts; repeats do not retrigger', async () => {
      const { source } = await ordinaryFailure('/script');
      const firstView = getImportView(source.id, db);
      if (firstView.phase !== 'error' || firstView.error?.reason !== 'thin' || firstView.browserAction !== true) {
        throw new Error('expected thin failure with browser action');
      }
      const scriptBefore = requests.filter((entry) => entry.path === '/script').length;
      const launcherBefore = launched.length;
      const started = await startBrowserAttempt(source.id, { db, client: model(), launch: trackedLaunch });
      if (!started.ok) throw new Error('browser attempt did not start');
      const reviewed = await waitForPhase(source.id, 'review');
      if (reviewed.log[0]?.detail !== t('import.log.browser.done')) throw new Error('missing browser done detail');
      if (!reviewed.log[1]?.detail.startsWith('去除导航与广告 · ')) throw new Error('missing extract detail');
      if (!reviewed.drafts || reviewed.drafts.total < 1) throw new Error('no drafts generated');
      if (requests.filter((entry) => entry.path === '/script').length !== scriptBefore + 1) {
        throw new Error('expected exactly one browser page load');
      }
      if (launched.length !== launcherBefore + 1) throw new Error('expected exactly one browser launch');
      if (launched.at(-1)!.isConnected()) throw new Error('browser not closed');
      const repeat = await startBrowserAttempt(source.id, { db, client: model(), launch: trackedLaunch });
      if (repeat.ok || repeat.status !== 409) throw new Error('repeat attempt was not rejected');
      if (launched.length !== launcherBefore + 1) throw new Error('repeat launched another browser');
    });

    await check('P106-02', '401/403, always short, challenge, unavailable and timeout restore the original failure', async () => {
      const cases: { pathname: string; reason: 'login' | 'thin' | 'manual'; expectedDetailPart: string; launch?: BrowserLauncher; timeoutMs?: number }[] = [
        { pathname: '/login403', reason: 'login', expectedDetailPart: 'HTTP 403 · 页面可能需要登录' },
        { pathname: '/thin', reason: 'thin', expectedDetailPart: '正文只有 ' },
        { pathname: '/challenge', reason: 'thin', expectedDetailPart: '正文只有 ' },
        { pathname: '/cross', reason: 'thin', expectedDetailPart: '正文只有 ' },
        { pathname: '/thin', reason: 'thin', expectedDetailPart: '正文只有 ', launch: async () => { throw new Error('browser missing'); } },
      ];
      for (const item of cases) {
        const { source } = await ordinaryFailure(item.pathname);
        if (source.failReason !== item.reason) throw new Error(`${item.pathname}: ordinary reason ${source.failReason}`);
        const originalLog = getLatestRun(source.id, db)!.log.map((line) => ({ ...line }));
        const started = await startBrowserAttempt(source.id, {
          db, client: model(), launch: item.launch ?? trackedLaunch, timeoutMs: item.timeoutMs,
        });
        if (!started.ok) throw new Error(`${item.pathname}: attempt not started`);
        const after = await waitForPhase(source.id, 'error');
        const latest = getLatestRun(source.id, db)!;
        if (latest.kind !== 'browser' || latest.status !== 'failed') throw new Error('browser run status wrong');
        const expectedLog = originalLog.map((line, index) =>
          index === originalLog.length - 1 ? { ...line, browserFailed: true } : line);
        if (JSON.stringify(latest.log) !== JSON.stringify(expectedLog)) throw new Error(`${item.pathname}: log not restored`);
        if (!latest.log.at(-1)!.detail.includes(item.expectedDetailPart)) throw new Error(`${item.pathname}: detail changed`);
        if (after.error?.reason !== item.reason) throw new Error(`${item.pathname}: reason changed`);
        if (after.browserAction) throw new Error(`${item.pathname}: action still offered`);
        if (after.drafts) throw new Error(`${item.pathname}: drafts leaked`);
      }

      const timeoutSource = createSource({
        kind: 'web', title: `${base}/slow`, url: `${base}/slow`, status: 'failed', failReason: 'thin',
        options: { deck: 'auto', kind: 'auto', size: 'standard' },
      }, db);
      const timeoutRun = startRun(timeoutSource.id, db);
      const timeoutLog = [
        { step: 'fetch' as const, status: 'ok' as const, detail: t('import.log.fetch', { name: 'slow', kb: '0.0' }), seconds: 0.1 },
        { step: 'extract' as const, status: 'err' as const, detail: t('import.log.err.thin', { chars: '5' }), seconds: 0.1 },
      ];
      finishRun(timeoutRun.id, { status: 'failed', seconds: 0.2, log: timeoutLog }, db);
      const before = launched.length;
      const startedAt = Date.now();
      const started = await startBrowserAttempt(timeoutSource.id, {
        db, client: model(), launch: trackedLaunch, timeoutMs: 800,
      });
      if (!started.ok) throw new Error('timeout attempt not started');
      const after = await waitForPhase(timeoutSource.id, 'error');
      if (Date.now() - startedAt > 6_000) throw new Error('timeout path took too long');
      if (launched.length !== before + 1 || launched.at(-1)!.isConnected()) throw new Error('timeout browser leaked');
      if (!after.log.at(-1)?.browserFailed || after.error?.reason !== 'thin') throw new Error('timeout failure not restored');
      if (JSON.stringify(getLatestRun(timeoutSource.id, db)!.log) !== JSON.stringify(timeoutLog.map((line, index) =>
        index === timeoutLog.length - 1 ? { ...line, browserFailed: true } : line))) throw new Error('timeout log mismatch');
    });

    await check('P106-04', 'no user cookies, isolated environments, all browsers closed', async () => {
      await renderPageWithBrowser(`${base}/set-cookie`, { launch: trackedLaunch, timeoutMs: 15_000 });
      const probe = await renderPageWithBrowser(`${base}/probe`, { launch: trackedLaunch, timeoutMs: 15_000 });
      if (!probe.html.includes('cookie=none;storage=none')) throw new Error('cookie or storage leaked into next attempt');
      const probeRequests = requests.filter((entry) => entry.path === '/probe');
      if (probeRequests.some((entry) => entry.cookie !== undefined)) throw new Error('probe request carried a cookie');
      const browserRequests = requests.filter((entry) => entry.browser);
      if (browserRequests.some((entry) => entry.cookie !== undefined)) throw new Error('browser request carried a cookie');
      if (new Set(launched).size !== launched.length) throw new Error('browser instance reused');
      if (launched.some((browser) => browser.isConnected())) throw new Error('browser still connected');
    });

    await check('P106-03', 'challenge detection is conservative and budgets remain 15s/30s', async () => {
      if (FETCH_TIMEOUT_MS !== 15_000 || BROWSER_RENDER_TIMEOUT_MS !== 30_000) throw new Error('timeout constants changed');
      if (!isChallengeOrLoginPage(challengeHtml) || !isChallengeOrLoginPage(loginWallHtml)) throw new Error('challenge samples missed');
      const normal = `<html><head><title>普通文章</title></head><body><p>${longParagraph.repeat(20)}验证码</p></body></html>`;
      if (isChallengeOrLoginPage(normal)) throw new Error('normal article misclassified');
      const error = await renderPageWithBrowser(`${base}/login403`, {
        launch: async () => { throw new Error('offline'); },
      }).catch((reason: unknown) => reason);
      if (!(error instanceof BrowserRenderError) || error.kind !== 'unavailable') throw new Error('unavailable mapping wrong');
    });

    const leaked = launched.filter((browser) => browser.isConnected()).length;
    log(`browsers launched: ${launched.length}; still connected: ${leaked}`);
    if (leaked > 0) {
      checks.push({ id: 'P106-04', name: 'all browsers closed at end', ok: false, detail: `${leaked} leaked` });
    }
  } finally {
    try { server?.closeAllConnections?.(); } catch { /* noop */ }
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    db.$client.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
    const failed = checks.filter((entry) => !entry.ok);
    log(`total checks: ${checks.length}; passed: ${checks.length - failed.length}; failed: ${failed.length}`);
    if (failed.length > 0) {
      for (const item of failed) log(`FAILED ${item.id} ${item.name}: ${item.detail}`);
      process.exitCode = 1;
    }
    const stamp = new Date().toISOString();
    const text = [
      `# P1-06 real-browser verification`,
      `- time: ${stamp}`,
      `- command: npx tsx scripts/verify-p1-06.ts`,
      `- result: ${failed.length === 0 ? 'PASS' : 'FAIL'}`,
      '',
      ...checks.map((entry) => `- [${entry.ok ? 'x' : ' '}] ${entry.id} ${entry.name} (${entry.detail})`),
      '',
      '## log',
      ...logLines,
      '',
    ].join('\n');
    const outPrefix = process.env.SHIXI_VERIFY_OUT_PREFIX ?? '';
    fs.writeFileSync(path.join(outDir, `${outPrefix}verify-p1-06.txt`), text);
    fs.writeFileSync(path.join(outDir, `${outPrefix}verify-p1-06.json`), JSON.stringify({
      time: stamp, result: failed.length === 0 ? 'PASS' : 'FAIL', checks, log: logLines,
    }, null, 2));
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
