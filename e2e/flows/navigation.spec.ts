import { expect, test } from '@playwright/test';
import { acquireSeedLock, releaseSeedLock, resetE2E, seedE2E } from './seed';

test.setTimeout(120_000);

test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

test('B-01 B-ST-01 navigates the five destinations and marks the current item', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-screen', 'today');
  await expect(page.getByTestId('sh-nav-item')).toHaveCount(5);
  await expect(page.locator('[data-testid="sh-nav-item"][data-target="settings"]')).toHaveAttribute('href', '/settings');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('23');

  const importLink = page.locator('[data-testid="sh-nav-item"][data-target="import"]');
  await expect(importLink).toHaveAttribute('href', '/import');

  await page.locator('[data-testid="sh-nav-item"][data-target="settings"]').click();
  await expect(page).toHaveURL('/settings');
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-screen', 'settings');
  await expect(page.locator('[data-testid="sh-nav-item"][data-target="settings"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('st-page')).toBeVisible();

  await page.locator('[data-testid="sh-nav-item"][data-target="library"]').click();
  await expect(page).toHaveURL('/library');
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-screen', 'library');
  await expect(page.locator('[data-testid="sh-nav-item"][data-target="library"]')).toHaveAttribute('data-current', 'true');

  await page.locator('[data-testid="sh-nav-item"][data-target="review"]').click();
  await expect(page).toHaveURL('/review');
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-screen', 'review');

  await page.locator('[data-testid="sh-nav-item"][data-target="today"]').click();
  await expect(page).toHaveURL('/');
});

test('B-02 start, import and home links point at their routes', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('td-start')).toHaveAttribute('href', '/review');
  await page.goto('/library');
  await expect(page.getByTestId('lb-import')).toHaveAttribute('href', '/import');
});

test('B-02 empty states present the import and home actions', async ({ page }) => {
  resetE2E();
  await page.goto('/');
  await expect(page.getByTestId('td-empty')).toBeVisible();
  await expect(page.getByTestId('td-empty-cta')).toHaveAttribute('href', '/import');
  await page.goto('/library');
  await expect(page.getByTestId('lb-empty')).toBeVisible();
  await expect(page.getByTestId('lb-empty-cta')).toHaveAttribute('href', '/import');
  await page.goto('/review');
  await expect(page.getByTestId('rv-empty')).toBeVisible();
  await expect(page.getByTestId('rv-empty-import')).toHaveAttribute('href', '/import');
  await expect(page.getByTestId('rv-empty-home')).toHaveAttribute('href', '/');
});

test('B-03 a recent row opens its lesson and marks 资料库 current', async ({ page }) => {
  await page.goto('/');
  const row = page.getByTestId('td-rec-row').first();
  const title = await row.getByTestId('td-rec-title').innerText();
  await row.click();
  await expect(page).toHaveURL(/\/lesson\//);
  await expect(page.getByTestId('ls-title')).toHaveText(title);
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-screen', 'lesson');
  await expect(page.locator('[data-testid="sh-nav-item"][data-target="library"]')).toHaveAttribute('data-current', 'true');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('23');
});

test('B-03 a library row opens its lesson; cheat view survives a reload', async ({ page }) => {
  await page.goto('/library');
  const row = page.getByTestId('lb-row').first();
  const title = await row.getByTestId('lb-row-title').innerText();
  await row.click();
  await expect(page.getByTestId('ls-title')).toHaveText(title);
  await expect(page.getByTestId('ls-view-read')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('ls-view-cheat').click();
  await expect(page).toHaveURL(/\?view=cheat$/);
  await expect(page.getByTestId('ls-cheat')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('ls-cheat')).toBeVisible();
  await expect(page.getByTestId('ls-view-cheat')).toHaveAttribute('aria-pressed', 'true');
});