import { createServer, type Server } from 'node:http';
import { expect, test } from '@playwright/test';
import { t } from '../../src/copy/zh-CN';
import { acquireSeedLock, releaseSeedLock, seedE2E } from './seed';

test.setTimeout(120_000);

const longParagraph = '这是一段用于验证浏览器渲染提取与后续流程的中文正文，内容足够长，能够超过两百个非空白字符的判断门槛。'
  + '正文会进入分类、萃取、引用校验与课程页生成步骤，所有模型调用都使用仓库中的假客户端样例，不访问外网。'
  + '继续补充页面正文，覆盖章节切分与卡片生成过程，确保成功后产出待审草稿。'
  + '再补充一段说明：浏览器尝试成功后按照实际步骤记录日志，后续失败按实际出错步骤报告。';

let server: Server;
let base = '';
const scriptRequests: string[] = [];
const flowRequests: { path: string; browser: boolean }[] = [];

function scriptPageHtml(): string {
  return `<html><head><title>脚本样例</title></head><body><div id="app">Loading</div>
    <script>window.addEventListener('load', () => { document.getElementById('app').innerHTML =
      '<article><h1>脚本样例文章</h1><h2>第一节</h2><p>${longParagraph}</p><h2>第二节</h2><p>${longParagraph}</p></article>'; });</script></body></html>`;
}

const scriptShellHtml = '<html><head><title>脚本样例</title></head><body><div id="app">Loading</div></body></html>';

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    const browserRequest = req.headers['sec-fetch-mode'] === 'navigate';
    if (pathname === '/script') {
      scriptRequests.push(pathname);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(scriptPageHtml());
      return;
    }
    if (pathname === '/slow-script') {
      flowRequests.push({ path: pathname, browser: browserRequest });
      if (browserRequest) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(scriptPageHtml());
      } else {
        setTimeout(() => {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end(scriptShellHtml);
        }, 800);
      }
      return;
    }
    if (pathname === '/slow-browser-script') {
      flowRequests.push({ path: pathname, browser: browserRequest });
      if (browserRequest) {
        setTimeout(() => {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end(scriptPageHtml());
        }, 2_500);
      } else {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(scriptShellHtml);
      }
      return;
    }
    res.writeHead(404).end('not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('server address missing');
  base = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test.beforeEach(async () => {
  scriptRequests.length = 0;
  flowRequests.length = 0;
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

test('P106-01/P106-03 link failure offers one browser retry, streams drafts and resets on rerun', async ({ page }) => {
  const url = `${base}/script`;
  await page.goto('/import');
  await page.getByTestId('im-url').fill(url);
  await page.getByTestId('im-run').click();
  await expect(page).toHaveURL(/\/import\?source=/);
  const action = page.getByTestId('im-log-browser-action');
  await expect(action).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('im-log-detail-text').last()).toHaveText(/^正文只有 \d+ 字$/);
  expect(scriptRequests).toHaveLength(1);

  // Not clicking does not launch the browser.
  await page.waitForTimeout(300);
  expect(scriptRequests).toHaveLength(1);

  // Changing the link invalidates the action; restoring the same link brings it back.
  await page.getByTestId('im-url').fill(`${url}?changed=1`);
  await expect(action).toHaveCount(0);
  await page.getByTestId('im-url').fill(url);
  await expect(action).toBeVisible();

  await action.click();
  const rows = page.getByTestId('im-dr-row');
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });
  const lines = page.getByTestId('im-log-line');
  await expect(lines).toHaveCount(6);
  await expect(lines.nth(0).getByTestId('im-log-detail-text')).toHaveText(t('import.log.browser.done'));
  await expect(lines.nth(1).getByTestId('im-log-detail-text')).toHaveText(/^去除导航与广告 · \d+ 字 · \d+ 个章节$/);
  await expect(action).toHaveCount(0);
  expect(scriptRequests).toHaveLength(2);

  // Reload keeps the reviewed result and never offers the used attempt again.
  await page.reload();
  await expect(page.getByTestId('im-dr-row').first()).toBeVisible({ timeout: 15_000 });
  await expect(action).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(scriptRequests).toHaveLength(2);

  // Rerun is a new ordinary import; failing thin again grants one new browser attempt, usable by keyboard.
  await page.getByTestId('im-run').click();
  await expect(action).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('im-log-detail-text').last()).toHaveText(/^正文只有 \d+ 字$/);
  expect(scriptRequests).toHaveLength(3);
  await action.focus();
  await page.keyboard.press('Enter');
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('im-log-line').nth(0).getByTestId('im-log-detail-text')).toHaveText(t('import.log.browser.done'));
  await expect(action).toHaveCount(0);
  expect(scriptRequests).toHaveLength(4);
});


test('P106-03 slow thin failure while staying on /import shows the browser action without reload', async ({ page }) => {
  const url = `${base}/slow-script`;
  await page.goto('/import');
  await page.getByTestId('im-url').fill(url);
  await page.getByTestId('im-run').click();
  await expect(page).toHaveURL(/\/import\?source=/);
  await expect(page.getByTestId('im-log')).toHaveAttribute('data-phase', 'running');
  const action = page.getByTestId('im-log-browser-action');
  await expect(action).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('im-log-key').last()).toHaveText(t('import.step.extract'));
  await expect(page.getByTestId('im-log-detail-text').last()).toHaveText(/^正文只有 \d+ 字$/);
  expect(flowRequests.filter((entry) => entry.path === '/slow-script' && !entry.browser)).toHaveLength(1);

  await action.click();
  await expect(page.getByTestId('im-dr-row').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('im-log-line').nth(0).getByTestId('im-log-detail-text')).toHaveText(t('import.log.browser.done'));
  await expect(action).toHaveCount(0);
  expect(flowRequests.filter((entry) => entry.path === '/slow-script' && entry.browser)).toHaveLength(1);
  const sourceId = new URL(page.url()).searchParams.get('source')!;
  expect((await page.request.post(`/api/import/${sourceId}/browser`)).status()).toBe(409);
});

test('B-07/P106-03 browser attempt keeps running after leaving /import and returning, with one render', async ({ page }) => {
  const url = `${base}/slow-browser-script`;
  await page.goto('/import');
  await page.getByTestId('im-url').fill(url);
  await page.getByTestId('im-run').click();
  const action = page.getByTestId('im-log-browser-action');
  await expect(action).toBeVisible({ timeout: 15_000 });
  await action.click();
  await expect(page.getByTestId('im-log-detail-text').first()).toHaveText(t('import.log.browser.running'), { timeout: 10_000 });
  const sourceUrl = page.url();
  const sourceId = new URL(sourceUrl).searchParams.get('source')!;

  await page.goto('/');
  await expect(page.getByTestId('td-title')).toBeVisible();
  await page.goto(sourceUrl);
  await expect(page.getByTestId('im-log')).toHaveAttribute('data-phase', 'running');
  await expect(page.getByTestId('im-log-detail-text').first()).toHaveText(t('import.log.browser.running'));
  await expect(page.getByTestId('im-log-browser-action')).toHaveCount(0);
  expect((await page.request.post(`/api/import/${sourceId}/browser`)).status()).toBe(409);

  await expect(page.getByTestId('im-dr-row').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('im-log-line').nth(0).getByTestId('im-log-detail-text')).toHaveText(t('import.log.browser.done'));
  await expect(page.getByTestId('im-log-browser-action')).toHaveCount(0);
  expect(flowRequests.filter((entry) => entry.path === '/slow-browser-script' && entry.browser)).toHaveLength(1);
  expect(flowRequests.filter((entry) => entry.path === '/slow-browser-script' && !entry.browser)).toHaveLength(1);
  expect((await page.request.post(`/api/import/${sourceId}/browser`)).status()).toBe(409);

  await page.reload();
  await expect(page.getByTestId('im-dr-row').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('im-log-browser-action')).toHaveCount(0);
});
