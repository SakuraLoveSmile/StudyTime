import { expect, test } from '@playwright/test';

test('S-23 S-27 shows review keyboard hints on desktop only', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/dev/frames?state=review-question');
  await expect(page.getByTestId('rv-keys')).toBeVisible();
  await expect(page.getByTestId('rv-reveal-kbd')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('rv-keys')).toBeHidden();
  await expect(page.getByTestId('rv-reveal-kbd')).toBeHidden();
});

test('S-27 lays out four ratings in two rows at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/frames?state=review-answer');
  await expect(page.getByTestId('rv-keys')).toBeHidden();
  const cells = await page.getByTestId('rv-rate').evaluateAll(items => items.map(el => {
    const { top, left } = el.getBoundingClientRect();
    return { top, left };
  }));
  expect(cells).toHaveLength(4);
  expect(cells[0].top).toBe(cells[1].top);
  expect(cells[2].top).toBe(cells[3].top);
  expect(cells[0].top).toBeLessThan(cells[2].top);
  expect(cells[0].left).toBe(cells[2].left);
  expect(cells[1].left).toBe(cells[3].left);
  expect(cells[0].left).toBeLessThan(cells[1].left);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
