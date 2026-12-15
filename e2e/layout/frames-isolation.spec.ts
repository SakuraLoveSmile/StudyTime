import { rmSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { layoutDbPath } from '../../playwright.config';
import { closeDatabase, openDatabase } from '../../src/lib/db/client';
import { updateSettings } from '../../src/lib/db/repo';

function htmlTag(html: string): string {
  return /<html[^>]*>/.exec(html)?.[0] ?? '';
}

test('R2 dev frames SSR ignores SQLite settings while product routes still render them', async ({ page }) => {
  for (const suffix of ['', '-wal', '-shm']) rmSync(`${layoutDbPath}${suffix}`, { force: true });
  const db = openDatabase(layoutDbPath);
  try {
    updateSettings({ theme: 'dark', fontScale: 1.25 }, db);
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
    for (const suffix of ['', '-wal', '-shm']) rmSync(`${layoutDbPath}${suffix}`, { force: true });
  }
});
