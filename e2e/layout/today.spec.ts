import { expect, test } from '@playwright/test';

for (const width of [1280, 390]) {
  test(`S-03 logo visibility at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    await page.goto('/dev/frames?state=today');
    const logo = page.getByTestId('sh-logo');
    if (width === 390) await expect(logo).toBeHidden();
    else await expect(logo).toBeVisible();
  });
}

for (const state of ['today', 'today-edge']) {
  test(`S-27 narrow layout for ${state}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dev/frames?state=' + state);
    const sub = await page.getByTestId('td-sub').boundingBox();
    const start = await page.getByTestId('td-start').boundingBox();
    expect(start!.y).toBeGreaterThanOrEqual(sub!.y + sub!.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    if (state === 'today-edge') {
      for (const id of ['td-deck-name', 'td-rec-title']) {
        const clipped = await page.getByTestId(id).first().evaluate(el => ({
          overflow: getComputedStyle(el).textOverflow, fits: el.scrollWidth <= el.clientWidth,
        }));
        expect(clipped).toEqual({ overflow: 'ellipsis', fits: false });
      }
    }
  });
}
