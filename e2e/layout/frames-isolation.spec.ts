import { expect, test } from '@playwright/test';
import { layoutDbPath } from '../../playwright.config';
import { closeDatabase, openDatabase } from '../../src/lib/db/client';
import { getSettings, replaceSettings, updateSettings } from '../../src/lib/db/repo';
import type { SettingsValues } from '../../src/lib/settings/schema';

function htmlTag(html: string): string {
  return /<html[^>]*>/.exec(html)?.[0] ?? '';
}

test('R2 dev frames SSR ignores SQLite settings while product routes still render them', async ({ page }) => {
  let previous: SettingsValues;
  const db = openDatabase(layoutDbPath);
  try {
    previous = getSettings(db);
    expect(updateSettings({ theme: 'dark', fontScale: 1.25 }, db).ok).toBe(true);
  } finally {
    closeDatabase(db);
  }
  try {
    const today = await page.request.get('/dev/frames?state=today');
    expect(today.status()).toBe(200);
    const todayTag = htmlTag(await today.text());
    expect(todayTag).toBe('<html lang="zh-CN">');
    expect(todayTag).not.toContain('data-theme');
    expect(todayTag).not.toContain('--font-scale');

    const settings = await page.request.get('/dev/frames?state=settings-default');
    expect(settings.status()).toBe(200);
    const settingsTag = htmlTag(await settings.text());
    expect(settingsTag).toBe('<html lang="zh-CN">');
    expect(settingsTag).not.toContain('data-theme');
    expect(settingsTag).not.toContain('--font-scale');

    const product = await page.request.get('/settings');
    expect(product.status()).toBe(200);
    const productTag = htmlTag(await product.text());
    expect(productTag).toContain('data-theme="dark"');
    expect(productTag).toContain('--font-scale:1.25');
  } finally {
    // Change the settings in place: replacing the file would leave the dev server's
    // open connection pointing at the old inode. Restore what was there for the next test.
    const db = openDatabase(layoutDbPath);
    try {
      replaceSettings(previous!, db);
    } finally {
      closeDatabase(db);
    }
  }
});
