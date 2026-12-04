import { expect, test } from '@playwright/test';
import fixture from '../../docs/design/mvp/2026-12-03/fixtures/canvas-data.json' with { type: 'json' };

for (const state of ['library','library-empty','lesson-read','lesson-open','lesson-deep','lesson-source','lesson-cheat']) {
  test(`S-27 ${state} fits at 390px with a single TOC row`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dev/frames?state=' + state);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    if (state.startsWith('lesson-')) {
      const tops = await page.getByTestId('ls-toc-item').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().top));
      expect(tops.length).toBe(5);
      expect(new Set(tops).size).toBe(1);
    }
  });
}
test('B-15 jumps directly to the section in either lesson view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const state of ['lesson-read','lesson-cheat']) {
    await page.goto('/dev/frames?state=' + state);
    const link = page.getByTestId('ls-toc-item').last();
    const id = await link.getAttribute('data-section');
    await link.click();
    await expect(page).toHaveURL(new RegExp('#' + id + '$'));
    await expect(page.locator('[id="' + id + '"]')).toBeInViewport();
    expect(await page.locator('html').evaluate(el => getComputedStyle(el).scrollBehavior)).toBe('auto');
  }
});

test('B-17 opens the verified Chinese quotation at its position in the original page', async ({ page, context }) => {
  const quote = fixture.cards['redis-fast'].src.quote;
  await context.route('https://blog.example.dev/**', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><div style="height:2400px"></div>'
      + '<p id="passage">' + quote + '</p><div style="height:1200px"></div></html>',
  }));
  await page.goto('/dev/frames?state=lesson-source');
  const open = page.waitForEvent('popup');
  await page.getByTestId('ls-orig-link').click();
  const article = await open;
  await article.bringToFront();
  await expect(article.locator('#passage')).toHaveText(quote);
  await expect(article.locator('#passage')).toBeInViewport();
});
