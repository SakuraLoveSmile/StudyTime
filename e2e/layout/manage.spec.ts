import { expect, test } from '@playwright/test';

const states = [
  'lesson-card-menu', 'lesson-card-paused', 'lesson-delete-card',
  'library-source-menu', 'library-move-source', 'library-rename-deck', 'library-delete-source',
  'today-empty-theme',
];

const dialogs = new Set(['lesson-delete-card', 'library-move-source', 'library-rename-deck', 'library-delete-source']);

for (const width of [1280, 390]) {
  for (const state of states) {
    test(`S-MG-08 ${state} fits at ${width}px without overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
      const response = await page.goto(`/dev/frames?state=${state}`);
      expect(response?.status()).toBe(200);
      await expect(page.getByTestId('sh-app')).toBeVisible();
      const images = await page.locator('svg, img').evaluateAll((elements) => elements.filter((element) => {
        const root = element.getRootNode();
        const hiddenTool = root instanceof ShadowRoot && root.host.localName === 'nextjs-portal' && !element.checkVisibility();
        const inSearch = !!element.closest('[data-testid="ps-form"], [data-testid="ps-results"], [data-testid="ps-empty"]');
        return !hiddenTool && !inSearch;
      }).map((element) => element.outerHTML));
      expect(images).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      if (dialogs.has(state)) await expect(page.locator('[role="dialog"]')).toBeVisible();
    });
  }
}

test('S-MG-04 running source has no management and the source menu is complete', async ({ page }) => {
  await page.goto('/dev/frames?state=library-source-menu');
  const running = page.locator('[data-testid="mg-source-row"][data-state="running"]');
  await expect(running).toHaveCount(1);
  await expect(running.getByTestId('mg-source-manage')).toHaveCount(0);
  await expect(page.getByTestId('mg-source-manage')).toHaveCount(7);
  await expect(page.getByTestId('mg-source-menu')).toBeVisible();
  await expect(page.getByTestId('mg-source-menu').getByRole('menuitem')).toHaveText([
    '移动到主题', '重命名主题', '删除来源',
  ]);
});

test('S-MG-01 S-MG-02 S-MG-03 card menu, paused chip and delete dialog are distinct', async ({ page }) => {
  await page.goto('/dev/frames?state=lesson-card-menu');
  await expect(page.getByTestId('mg-card-manage')).toHaveCount(1);
  await expect(page.getByTestId('mg-card-menu')).toBeVisible();
  await expect(page.getByTestId('mg-card-paused')).toHaveCount(0);

  await page.goto('/dev/frames?state=lesson-card-paused');
  await expect(page.locator('[data-testid="ls-card"][data-paused="true"]')).toHaveCount(1);
  await expect(page.getByTestId('mg-card-paused')).toHaveText('已暂停');
  await expect(page.getByTestId('mg-card-menu')).toHaveCount(0);
  await expect(page.getByTestId('ls-card')).toHaveCount(3);

  await page.goto('/dev/frames?state=lesson-delete-card');
  await expect(page.getByTestId('mg-card-confirm')).toHaveAttribute('role', 'dialog');
  await expect(page.getByTestId('mg-card-confirm-ok')).toHaveText('删除');
  await expect(page.getByTestId('mg-card-menu')).toHaveCount(0);
});

test('S-MG-11 move dialog defaults to Redis and excludes the current theme', async ({ page }) => {
  await page.goto('/dev/frames?state=library-move-source');
  const select = page.getByTestId('mg-move-select');
  await expect(select).toHaveValue('Redis');
  await expect(select.locator('option')).toHaveText(['Redis', '计算机网络', 'Java 并发']);
  await expect(page.getByTestId('mg-move-source')).toHaveText('来源：React Fiber 架构解析 · 当前主题：React');
});

test('S-MG-11 places the move arrow after the selected text with a 10px gap', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    await page.goto('/dev/frames?state=library-move-source');
    const measured = await page.getByTestId('mg-move-select').evaluate((select) => {
      const value = select.nextElementSibling as HTMLElement | null;
      if (!value) return null;
      const arrow = value.querySelector('span') as HTMLElement;
      const style = getComputedStyle(value);
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const textWidth = context.measureText(value.dataset.value ?? '').width;
      return {
        gap: arrow.offsetLeft - parseFloat(style.paddingLeft) - textWidth,
        arrowLeft: arrow.offsetLeft,
        selectWidth: select.clientWidth,
      };
    });
    expect(measured, `no value layer next to the select at ${width}`).not.toBeNull();
    expect(measured!.gap).toBeGreaterThan(9);
    expect(measured!.gap).toBeLessThan(11);
    expect(measured!.arrowLeft + 20).toBeLessThan(measured!.selectWidth / 2);
  }
});

test('S-MG-12 footer hints use --sx-text-sm at 1280 and hide at 390', async ({ page }) => {
  const cases: [state: string, keys: string, actions: string][] = [
    ['lesson-delete-card', 'mg-confirm-keys', 'mg-card-confirm-actions'],
    ['library-move-source', 'mg-move-keys', 'mg-move-actions'],
    ['library-rename-deck', 'mg-rename-keys', 'mg-rename-actions'],
    ['library-delete-source', 'mg-confirm-keys', 'mg-source-confirm-actions'],
  ];
  for (const [state, keys, actions] of cases) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/dev/frames?state=${state}`);
    const hint = page.getByTestId(keys);
    await expect(hint).toBeVisible();
    expect(await hint.evaluate((element) => getComputedStyle(element).fontSize)).toBe('13px');
    await expect(page.getByTestId(actions)).toBeVisible();
    await expect(page.getByTestId('mg-dialog-keys')).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/dev/frames?state=${state}`);
    await expect(page.getByTestId(keys)).toBeHidden();
  }
});