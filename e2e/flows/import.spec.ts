import { expect, test, type Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { cards } from '../../src/lib/db/schema';
import { acquireSeedLock, releaseSeedLock, seedE2E, withE2EDb } from './seed';

test.setTimeout(120_000);

const TEXT = 'TCP 建立连接需要三次握手：客户端发送 SYN，服务端回复 SYN-ACK，客户端再发送 ACK。\n\n'
  + 'HTTP 缓存分为强缓存和协商缓存。强缓存直接使用本地副本，协商缓存会用 ETag 向服务器确认。\n\n'
  + 'CDN 边缘节点未命中时会回源，回源会增加延迟和源站压力。合理的缓存策略可以显著降低回源率。\n\n'
  + '这份资料用于导入流程测试，内容足够长，能够通过粘贴正文的最短长度限制。'
  + '补充说明：连接建立后还要处理重传、滑动窗口与拥塞控制；缓存策略也需要结合业务选择。'
  + '继续补充更多正文内容，确保非空白字符数超过两百。';

test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

async function startTextImport(page: Page): Promise<string> {
  await page.goto('/import');
  await page.getByTestId('im-mode-text').click();
  await page.getByTestId('im-text').fill(TEXT);
  await page.getByTestId('im-run').click();
  await expect(page).toHaveURL(/\/import\?source=/);
  return page.url();
}

async function waitForDrafts(page: Page): Promise<void> {
  await expect(page.getByTestId('im-dr-row').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('im-log-sum')).toBeVisible();
}

test('B-06/B-24 a text import streams log lines, shows drafts and ignores a double start', async ({ page }) => {
  let posts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/import')) posts += 1;
  });
  await page.goto('/import');
  await page.getByTestId('im-mode-text').click();
  await page.getByTestId('im-text').fill(TEXT);
  await page.getByTestId('im-run').dblclick();
  await expect(page.getByTestId('im-run')).toHaveAttribute('data-busy', 'true');
  await expect(page).toHaveURL(/\/import\?source=/);
  expect(posts).toBe(1);

  await expect(page.getByTestId('im-log-line').first()).toBeVisible();
  await waitForDrafts(page);
  await expect(page.getByTestId('im-log-line')).toHaveCount(5);
  await expect(page.getByTestId('im-run')).toHaveText('重新萃取');
  await expect(page.getByTestId('im-dr-adopt')).toBeVisible();
});

test('B-07 leaving the import page does not stop the background run', async ({ page }) => {
  const url = await startTextImport(page);
  await expect(page.getByTestId('im-run')).toHaveAttribute('data-busy', 'true');
  await page.locator('[data-testid="sh-nav-item"][data-target="today"]').click();
  await expect(page).toHaveURL('/');
  await page.waitForTimeout(300);
  await page.goto(url);
  await expect(page.getByTestId('im-log')).toBeVisible();
  await waitForDrafts(page);
});

test('B-10 open lesson keeps the pending drafts', async ({ page }) => {
  const url = await startTextImport(page);
  await waitForDrafts(page);
  await page.getByTestId('im-dr-open').click();
  await expect(page).toHaveURL(/\/lesson\//);
  await expect(page.getByTestId('ls-title')).toBeVisible();
  await page.goto(url);
  await expect(page.getByTestId('im-dr-row').first()).toBeVisible();
});

test('B-09/B-24 adopting turns drafts into cards and repeated adopt is harmless', async ({ page }) => {
  const url = await startTextImport(page);
  await waitForDrafts(page);
  await page.getByTestId('im-dr-adopt').dblclick();
  await expect(page).toHaveURL(/\/lesson\//);
  await expect(page.getByTestId('ls-title')).toBeVisible();
  await expect(page.getByTestId('ls-card').first()).toBeVisible();
  await page.goto(url!);
  await expect(page).toHaveURL(/\/lesson\//);
});

test('B-13 rerun replaces pending drafts for the same source', async ({ page }) => {
  await startTextImport(page);
  await waitForDrafts(page);
  let reruns = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/rerun')) reruns += 1;
  });
  await page.getByTestId('im-run').click();
  await expect(page.getByTestId('im-run')).toHaveAttribute('data-busy', 'true');
  expect(reruns).toBe(1);
  await waitForDrafts(page);
  await expect(page.getByTestId('im-dr-row').first()).toBeVisible();
});
test('F starts the new text import and keeps the edited draft of the previous source', async ({ page }) => {
  const urlA = await startTextImport(page);
  await waitForDrafts(page);
  const sourceA = new URL(urlA).searchParams.get('source')!;
  withE2EDb((db) => {
    const draft = db.select().from(cards).where(eq(cards.sourceId, sourceA)).get()!;
    db.update(cards).set({ q: 'F edited question' }).where(eq(cards.id, draft.id)).run();
  });

  await page.locator('[data-testid="sh-nav-item"][data-target="import"]').click();
  await expect(page).toHaveURL('/import');
  await expect(page.getByTestId('im-url')).toHaveValue('');

  await page.getByTestId('im-mode-text').click();
  await page.getByTestId('im-text').fill(`${TEXT}\n\n第二份资料：${'另一段不同的正文内容，用来确认这次运行的是新资料。'.repeat(12)}`);
  await page.getByTestId('im-run').click();
  await expect(page.getByTestId('im-run')).toHaveAttribute('data-busy', 'true');
  await expect(page).toHaveURL(/\/import\?source=/);
  await expect(page).not.toHaveURL(urlA);
  await waitForDrafts(page);

  await page.goto(urlA);
  await waitForDrafts(page);
  await expect(page.getByTestId('im-dr-q').filter({ hasText: 'F edited question' })).toHaveCount(1);
});
