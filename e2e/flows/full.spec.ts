import { expect, test } from '@playwright/test';
import { acquireSeedLock, releaseSeedLock, seedE2E } from './seed';

test.setTimeout(120_000);

const TEXT = 'TCP 建立连接需要三次握手：客户端发送 SYN，服务端回复 SYN-ACK，客户端再发送 ACK。\n\n'
  + 'HTTP 缓存分为强缓存和协商缓存。强缓存直接使用本地副本，协商缓存会用 ETag 向服务器确认。\n\n'
  + 'CDN 边缘节点未命中时会回源，回源会增加延迟和源站压力。合理的缓存策略可以显著降低回源率。\n\n'
  + '这份资料用于完整链路测试，内容足够长，能够通过粘贴正文的最短长度限制。'
  + '补充说明：连接建立后还要处理重传、滑动窗口与拥塞控制；缓存策略也需要结合业务选择。'
  + '继续补充更多正文内容，确保非空白字符数超过两百。';

test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

test('full loop: paste text -> adopt -> lesson -> review one card', async ({ page }) => {
  await page.goto('/import');
  await page.getByTestId('im-mode-text').click();
  await page.getByTestId('im-text').fill(TEXT);
  await page.getByTestId('im-run').click();
  await expect(page.getByTestId('im-dr-row').first()).toBeVisible({ timeout: 20_000 });

  await page.getByTestId('im-dr-adopt').click();
  await expect(page).toHaveURL(/\/lesson\//);
  await expect(page.getByTestId('ls-card').first()).toBeVisible();

  await page.locator('[data-testid="sh-nav-item"][data-target="review"]').click();
  await expect(page).toHaveURL('/review');
  const progress = await page.getByTestId('rv-prog-text').innerText();
  const total = Number(/\/\s*(\d+)\s*张/.exec(progress)?.[1]);
  expect(total).toBeGreaterThanOrEqual(26);

  await page.getByTestId('rv-reveal').click();
  await expect(page.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');
  await page.locator('[data-testid="rv-rate"][data-rating="3"]').click();
  await expect(page.getByTestId('rv-prog-text')).toContainText('第 2 /');
});