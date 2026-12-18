// @vitest-environment node
import { createServer, type Server } from 'node:http';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { FETCH_TIMEOUT_MS } from './fetch';
import {
  BROWSER_RENDER_TIMEOUT_MS,
  BrowserRenderError,
  isChallengeOrLoginPage,
  renderPageWithBrowser,
  type BrowserLauncher,
} from './browser-render';

function fakeBrowser(options: { status?: number; html?: string; finalUrl?: string } = {}) {
  const page = {
    setDefaultTimeout: vi.fn(),
    setDefaultNavigationTimeout: vi.fn(),
    goto: vi.fn(async () => ({ status: () => options.status ?? 200 })),
    waitForLoadState: vi.fn(async () => {}),
    content: vi.fn(async () => options.html ?? '<html><body>ok</body></html>'),
    url: vi.fn(() => options.finalUrl ?? 'http://example.test/final'),
  };
  const context = { newPage: vi.fn(async () => page) };
  const browser = { newContext: vi.fn(async () => context), close: vi.fn(async () => {}) };
  return { browser, context, page };
}

it('P106-02 keeps the ordinary 15s fetch timeout and the independent 30s browser budget', () => {
  expect(FETCH_TIMEOUT_MS).toBe(15_000);
  expect(BROWSER_RENDER_TIMEOUT_MS).toBe(30_000);
});

it('P106-02 recognizes conservative challenge and login wall samples without flagging normal articles', () => {
  const challengeSamples = [
    '<html><head><title>Just a moment...</title></head><body>Checking your browser before accessing the site.</body></html>',
    '<html><head><title>安全验证</title></head><body><div>请完成安全验证</div></body></html>',
    '<html><body><div class="cf-turnstile"></div></body></html>',
    '<html><body><div class="g-recaptcha" data-sitekey="x"></div></body></html>',
    '<html><body><form><input type="text" name="u"><input type="password" name="p"><button>登录</button></form></body></html>',
  ];
  const longArticle = '<html><head><title>验证码系统设计</title></head><body><article>'
    + '<p>本文讨论验证码与人机验证的服务端设计，包括图形验证码、滑动验证与风控策略。</p>'
    + '<p>' + '正文内容继续展开，讲解验证码生成、过期与校验的实现细节。'.repeat(80) + '</p>'
    + '<script src="https://example.test/recaptcha/api.js"></script>'
    + '</article></body></html>';
  const shortArticle = '<html><head><title>普通文章</title></head><body><p>这篇文章提到验证码这个词，但正文正常。</p></body></html>';
  for (const sample of challengeSamples) expect(isChallengeOrLoginPage(sample)).toBe(true);
  expect(isChallengeOrLoginPage(longArticle)).toBe(false);
  expect(isChallengeOrLoginPage(shortArticle)).toBe(false);
});

it('P106-04 launches a fresh isolated browser/context without storage state and always closes it', async () => {
  const fake = fakeBrowser({ status: 200, html: '<html><body>rendered</body></html>' });
  const launch = vi.fn<BrowserLauncher>(async () => fake.browser as unknown as Browser);
  const page = await renderPageWithBrowser('http://example.test/page', { launch, timeoutMs: 5_000 });
  expect(page).toEqual({ status: 200, finalUrl: 'http://example.test/final', html: '<html><body>rendered</body></html>' });
  expect(launch).toHaveBeenCalledTimes(1);
  expect(launch.mock.calls[0]![0].timeout).toBeGreaterThan(0);
  expect(launch.mock.calls[0]![0].timeout).toBeLessThanOrEqual(5_000);
  expect(fake.browser.newContext).toHaveBeenCalledTimes(1);
  expect(fake.browser.newContext.mock.calls[0]).toEqual([]);
  expect(fake.browser.close).toHaveBeenCalledTimes(1);
});

it('P106-02 maps HTTP errors, launch failures and timeouts and releases the browser', async () => {
  const forbidden = fakeBrowser({ status: 403 });
  await expect(renderPageWithBrowser('http://example.test/private', {
    launch: async () => forbidden.browser as unknown as Browser,
  })).rejects.toMatchObject({ kind: 'http', status: 403 });
  expect(forbidden.browser.close).toHaveBeenCalledTimes(1);

  await expect(renderPageWithBrowser('http://example.test/private', {
    launch: async () => { throw new Error('browser executable missing'); },
  })).rejects.toMatchObject({ kind: 'unavailable' });

  const pending = Promise.withResolvers<Browser>();
  const timedOut = fakeBrowser();
  const rejection = renderPageWithBrowser('http://example.test/slow', {
    timeoutMs: 30,
    launch: () => pending.promise,
  });
  await expect(rejection).rejects.toMatchObject({ kind: 'timeout' });
  pending.resolve(timedOut.browser as unknown as Browser);
  await vi.waitFor(() => expect(timedOut.browser.close).toHaveBeenCalledTimes(1));
});

it('P106-02 keeps one total deadline instead of resetting it per stage', async () => {
  const fake = fakeBrowser({ status: 200 });
  let clock = 0;
  const launch = vi.fn(async () => {
    clock += 600;
    return fake.browser as unknown as Browser;
  });
  fake.page.goto.mockImplementation(async () => {
    clock += 600;
    return { status: () => 200 };
  });
  await expect(renderPageWithBrowser('http://example.test/page', {
    timeoutMs: 1_000,
    now: () => clock,
    launch,
  })).rejects.toBeInstanceOf(BrowserRenderError);
  await expect(renderPageWithBrowser('http://example.test/page', {
    timeoutMs: 1_000,
    now: () => clock,
    launch,
  })).rejects.toMatchObject({ kind: 'timeout' });
  expect(fake.browser.close).toHaveBeenCalled();
});

const scriptText = '这是一段由页面脚本渲染出来的中文正文，用来验证无头浏览器在运行页面脚本之后能够提取到足够的内容，而不是只看到最初的脚本外壳。'
  + '正文继续补充：无头浏览器打开本机样例页，等待脚本执行完成后读取渲染后的 HTML，再交给原有的正文提取与长度判断流程。'
  + '额外内容确保非空白字符数量明显超过两百个，让提取步骤可以通过，并进入后续的素材识别与卡片萃取阶段。'
  + '最后再补充一段说明文字，覆盖脚本渲染页面的典型场景与提取边界。';

const cookieText = 'Cookie 隔离样例页面的正文同样需要足够长，确保可以走通提取流程并检查新的一次浏览器尝试不会携带上一次种下的 Cookie 或本地存储。'
  + '这段文字用于模拟服务器设置 Cookie 与页面脚本写入 Cookie 和 localStorage 之后的场景。'
  + '下一次尝试必须新建隔离的浏览器与上下文，请求头里不包含任何用户 Cookie，也不复用上一次的浏览器资料。'
  + '继续补充内容，使非空白字符数超过两百个。';

let server: Server;
let base = '';
const requests: { path: string; cookie: string | undefined }[] = [];
let slowTimer: ReturnType<typeof setTimeout> | undefined;

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    requests.push({ path, cookie: req.headers.cookie });
    if (path === '/script') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<html><head><title>脚本样例</title></head><body><div id="app">Loading</div>
        <script>window.addEventListener('load', () => { document.getElementById('app').innerHTML =
          '<article><h2>脚本渲染正文</h2><p>${scriptText}</p></article>'; });</script></body></html>`);
      return;
    }
    if (path === '/cookie') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'server=secret; Path=/' });
      res.end(`<html><head><title>Cookie 样例</title></head><body><div id="app"></div>
        <script>document.cookie = 'client=secret; path=/'; localStorage.setItem('token', 'secret');
          document.getElementById('app').innerHTML = '<article><p>${cookieText}</p></article>';</script></body></html>`);
      return;
    }
    if (path === '/probe') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<html><head><title>探针</title></head><body><div id="out"></div>
        <script>document.getElementById('out').textContent = 'cookie=' + (document.cookie || 'none') + ';storage=' + (localStorage.getItem('token') || 'none');</script></body></html>`);
      return;
    }
    if (path === '/slow') {
      slowTimer = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end('<html><body>late</body></html>');
        }
      }, 5_000);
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
  if (slowTimer) clearTimeout(slowTimer);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

it('P106-01/P106-04 runs local scripts in real headless Chromium, isolates cookies and closes every browser', async () => {
  const launched: Browser[] = [];
  const launch: BrowserLauncher = async (options) => {
    const browser = await chromium.launch({ headless: true, timeout: options.timeout });
    launched.push(browser);
    return browser;
  };

  const scripted = await renderPageWithBrowser(`${base}/script`, { launch, timeoutMs: 15_000 });
  expect(scripted.status).toBe(200);
  expect(scripted.html).toContain('脚本渲染正文');
  expect(scripted.html).toContain('无头浏览器打开本机样例页');
  expect(launched.at(-1)!.isConnected()).toBe(false);
  expect(requests.filter((entry) => entry.path === '/script').every((entry) => entry.cookie === undefined)).toBe(true);

  await renderPageWithBrowser(`${base}/cookie`, { launch, timeoutMs: 15_000 });
  const probe = await renderPageWithBrowser(`${base}/probe`, { launch, timeoutMs: 15_000 });
  expect(probe.html).toContain('cookie=none;storage=none');
  const probeRequest = requests.filter((entry) => entry.path === '/probe').at(-1)!;
  expect(probeRequest.cookie).toBeUndefined();
  expect(launched).toHaveLength(3);
  expect(new Set(launched.map((browser) => browser)).size).toBe(3);
  for (const browser of launched) expect(browser.isConnected()).toBe(false);

  const started = Date.now();
  await expect(renderPageWithBrowser(`${base}/slow`, { launch, timeoutMs: 800 }))
    .rejects.toMatchObject({ kind: 'timeout' });
  expect(Date.now() - started).toBeLessThan(4_000);
  expect(launched.at(-1)!.isConnected()).toBe(false);
}, 30_000);
