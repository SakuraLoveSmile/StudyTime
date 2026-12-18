import { expect, test } from '@playwright/test';

const states = [
  'lesson-fu-idle',
  'lesson-fu-generating',
  'lesson-fu-added',
  'lesson-fu-failed',
  'review-fu-generating',
  'import-fu-draft',
  'library-fu-pending',
];

for (const width of [1280, 390]) {
  for (const state of states) {
    test(`S-FU-08 ${state} fits at ${width}px without horizontal overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
      const response = await page.goto(`/dev/frames?state=${state}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator('[data-testid="sh-app"]')).toBeVisible();
      const images = await page.locator('svg, img').evaluateAll(elements => elements.filter(element => {
        const root = element.getRootNode();
        const hiddenTool = root instanceof ShadowRoot && root.host.localName === 'nextjs-portal' && !element.checkVisibility();
        const inSearch = !!element.closest('[data-testid="ps-form"], [data-testid="ps-results"], [data-testid="ps-empty"]');
        return !hiddenTool && !inSearch;
      }).map(element => element.outerHTML));
      expect(images).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
}

for (const scale of ['1', '1.25'] as const) {
  test(`S-FU-08 failed chip stays inside the lesson card at 390px scale ${scale}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const response = await page.goto(`/dev/frames?state=lesson-fu-failed&w=390&scale=${scale}`);
    expect(response?.status()).toBe(200);
    if (scale !== '1') await page.addStyleTag({ content: ':root { --font-scale: 1.25; }' });
    const chip = page.getByTestId('an-fu-chip').first();
    const card = page.locator('[data-card="rdb-aof"]');
    await expect(chip).toBeVisible();
    await expect(page.getByTestId('fu-state').first()).toBeVisible();
    const [chipBox, cardBox] = await Promise.all([chip.boundingBox(), card.boundingBox()]);
    expect(chipBox).not.toBeNull();
    expect(cardBox).not.toBeNull();
    expect(chipBox!.x).toBeGreaterThanOrEqual(cardBox!.x);
    expect(chipBox!.x + chipBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 0.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}
