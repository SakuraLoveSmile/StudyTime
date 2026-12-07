import { expect, test } from '@playwright/test';
import { acquireSeedLock, releaseSeedLock, seedE2E } from './seed';

test.setTimeout(120_000);
test.use({ colorScheme: 'dark' });

test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

test('B-22 dark mode paints dark on the first frame without a theme script', async ({ page }) => {
  await page.addInitScript(() => {
    (window as typeof window & { __firstBackground?: string }).__firstBackground = undefined;
    requestAnimationFrame(() => {
      (window as typeof window & { __firstBackground?: string }).__firstBackground =
        getComputedStyle(document.body).backgroundColor;
    });
  });
  await page.goto('/');
  await expect(page.getByTestId('sh-app')).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    (window as typeof window & { __firstBackground?: string }).__firstBackground))
    .toBe('rgb(14, 16, 32)');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(14, 16, 32)');
  expect(await page.locator('html[data-theme]').count()).toBe(0);
  const inline = (await page.locator('script:not([src])').allTextContents()).join('\n');
  expect(inline).not.toContain('data-theme');
  expect(inline).not.toContain('documentElement.style');
});