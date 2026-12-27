import { expect, test } from '@playwright/test';
import { settingsManifest } from '../../scripts/frame-matrix';

for (const width of [1280, 390]) {
  for (const state of settingsManifest.states) {
    test(`S-ST settings ${state} fits at ${width}px without overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
      const response = await page.goto(`/dev/frames?state=${state}`);
      expect(response?.status()).toBe(200);
      await expect(page.getByTestId('st-page')).toBeVisible();
      await expect(page.getByTestId('st-head')).toBeVisible();
      const images = await page.locator('svg, img').evaluateAll((elements) => elements.filter((element) => {
        const root = element.getRootNode();
        const hiddenTool = root instanceof ShadowRoot && root.host.localName === 'nextjs-portal' && !element.checkVisibility();
        return !hiddenTool;
      }).map((element) => element.outerHTML));
      expect(images).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
        .toBeLessThanOrEqual(0);
    });
  }
}

test('S-ST-01–04 settings structure uses the agreed testids and groups', async ({ page }) => {
  await page.goto('/dev/frames?state=settings-default');
  await expect(page.getByTestId('sh-nav-item')).toHaveCount(5);
  await expect(page.locator('[data-testid="sh-nav-item"][data-target="settings"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('st-page')).toBeVisible();
  await expect(page.getByTestId('st-head').getByTestId('st-title')).toBeVisible();
  await expect(page.getByTestId('st-status')).toHaveAttribute('role', 'status');
  await expect(page.getByTestId('st-sec-appearance')).toBeVisible();
  await expect(page.getByTestId('st-sec-review')).toBeVisible();
  await expect(page.getByTestId('st-sec-model')).toBeVisible();
  await expect(page.getByTestId('st-sec-title')).toHaveCount(3);
  await expect(page.getByTestId('st-theme')).toHaveAttribute('role', 'group');
  await expect(page.getByTestId('st-theme')).toHaveAttribute('aria-label', '主题');
  await expect(page.getByTestId('st-theme-system')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('st-font-scale')).toHaveAttribute('aria-label', '字体大小');
  await expect(page.getByTestId('st-scale-standard')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('st-daily-new')).toHaveValue('20');
  await expect(page.getByTestId('st-daily-hint')).toHaveText('今日可学 20 张新卡，另有 3 张待复习。');
  await expect(page.getByTestId('st-interval-365')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('st-model-id')).toHaveValue('group/token-plan');
  await expect(page.getByTestId('st-model-fetch')).toHaveText('获取可用模型');
  await expect(page.getByTestId('st-model-select').locator('option')).toHaveText(['group/token-plan', 'auto/qwen4-max']);
  await expect(page.getByTestId('st-model-hint')).toHaveAttribute('data-state', 'idle');
  await expect(page.getByTestId('st-reset')).toHaveText('恢复默认');
  for (const id of ['st-sub', 'st-theme-hint', 'st-scale-hint', 'st-daily-unit', 'st-model-list-label']) {
    await expect(page.getByTestId(id)).toHaveCount(0);
  }
});

test('B-ST-02/B-ST-03 dev frames apply theme and font scale attributes, including scale 1.25', async ({ page }) => {
  await page.goto('/dev/frames?state=settings-saved');
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-scale'))).toBe('1.15');
  await expect(page.getByTestId('st-scale-medium')).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/dev/frames?state=settings-theme-dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByTestId('st-theme-dark')).toHaveAttribute('aria-pressed', 'true');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/frames?state=settings-default&scale=1.25');
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-scale'))).toBe('1.25');
  await expect(page.getByTestId('st-scale-large')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(0);
});
