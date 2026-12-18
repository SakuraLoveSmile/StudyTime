import { expect, test, type Page } from '@playwright/test';

async function openFrame(page: Page, state: string, options: { width: number; scale?: number; source?: string } = { width: 1280 }) {
  const { width, scale = 1, source } = options;
  await page.setViewportSize({ width, height: width === 1280 ? 800 : 844 });
  const params = new URLSearchParams({ state, w: String(width) });
  if (scale !== 1) params.set('scale', String(scale));
  if (source) params.set('source', source);
  await page.goto(`/dev/frames?${params.toString()}`);
  if (scale !== 1) await page.addStyleTag({ content: `:root { --font-scale: ${scale}; }` });
  await expect(page.getByTestId('sh-app')).toBeVisible();
}

test('P1-05 review library meta uses accent and narrow import button matches the design', async ({ page }) => {
  await openFrame(page, 'entry', { width: 1280 });
  const metaColor = () => page.getByTestId('lb-row-meta').first().evaluate((el) => getComputedStyle(el).color);
  expect(await metaColor()).toBe('rgb(51, 65, 194)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await openFrame(page, 'entry', { width: 1280 });
  expect(await metaColor()).toBe('rgb(144, 154, 255)');
  await page.emulateMedia({ colorScheme: 'light' });

  const cases: [width: number, scale: number, x: number, y: number, w: number, formY: number][] = [
    [390, 1, 288, 73, 86, 135],
    [390, 1.25, 273, 84, 101, 153],
    [320, 1.25, 203, 84, 101, 153],
  ];
  for (const [width, scale, x, y, w, formY] of cases) {
    await openFrame(page, 'entry', { width, scale });
    const box = await page.getByTestId('lb-import').boundingBox();
    expect(Math.round(box!.x), `${width} ${scale} x`).toBe(x);
    expect(Math.round(box!.y), `${width} ${scale} y`).toBe(y);
    expect(Math.round(box!.width), `${width} ${scale} w`).toBe(w);
    expect(Math.round(box!.height), `${width} ${scale} h`).toBe(44);
    const form = await page.getByTestId('ps-form').boundingBox();
    expect(Math.round(form!.y), `${width} ${scale} form y`).toBe(formY);
  }
  await openFrame(page, 'results', { width: 390, source: 'Redis 高频面试题 30 问' });
  const filteredBox = await page.getByTestId('lb-import').boundingBox();
  expect([Math.round(filteredBox!.x), Math.round(filteredBox!.y), Math.round(filteredBox!.width), Math.round(filteredBox!.height)])
    .toEqual([288, 73, 86, 44]);
});

test('S-01 S-03 search results, highlights, desktop panel and compact select are mutually exclusive', async ({ page }) => {
  await openFrame(page, 'results', { width: 1280 });
  await expect(page.getByRole('search', { name: '资料库搜索' })).toBeVisible();
  await expect(page.getByTestId('ps-count')).toHaveText('6 张卡片');
  const rows = page.getByTestId('ps-row');
  await expect(rows).toHaveCount(6);
  expect(await rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-card')))).toEqual([
    'cache-pattern', 'cache-expire', 'http-validator', 'react-memo', 'redis-expiry', 'http-304',
  ]);
  expect(await rows.first().getByTestId('ps-highlight').allTextContents()).toEqual(['缓存', '缓存']);
  await expect(page.getByTestId('ps-filter')).toBeVisible();
  await expect(page.getByTestId('ps-filter-compact')).toBeHidden();
  await expect(page.getByTestId('ps-keys')).toBeVisible();
  await expect(page.getByTestId('ps-filter-option')).toHaveCount(4);
  await expect(page.getByTestId('ps-filter-title')).toHaveText('按来源筛选');
  await expect(page.getByTestId('ps-filter')).toContainText('3 份');
  await expect(rows.first().locator('button')).toHaveCount(0);

  await openFrame(page, 'results', { width: 390 });
  await expect(page.getByTestId('ps-filter')).toBeHidden();
  await expect(page.getByTestId('ps-filter-compact')).toBeVisible();
  const select = page.getByTestId('ps-filter-select');
  await expect(select).toBeVisible();
  await expect(select).toHaveAttribute('aria-label', '按来源筛选');
  await expect(select).toHaveAttribute('data-key', 'source');
  expect(await select.locator('option').allTextContents()).toEqual([
    '全部来源', 'Redis 高频面试题 30 问', 'HTTP 缓存机制详解', 'React 状态管理清单',
  ]);
  await expect(page.getByTestId('ps-keys')).toBeHidden();
  await expect(page.getByTestId('ps-row')).toHaveCount(6);
});

test('S-03 filtered frame keeps all-source counts, visible count and active scope', async ({ page }) => {
  await openFrame(page, 'results', { width: 1280, source: 'Redis 高频面试题 30 问' });
  await expect(page.getByTestId('ps-row')).toHaveCount(2);
  await expect(page.getByTestId('ps-count')).toHaveText('2 张卡片');
  await expect(page.getByTestId('ps-scope')).toContainText('Redis 高频面试题 30 问');
  await expect(page.getByTestId('ps-reset')).toHaveText('显示全部');
  const options = page.getByTestId('ps-filter-option');
  await expect(options.nth(0)).toContainText('6');
  await expect(options.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(options.nth(1)).toContainText('2');
  await expect(page.getByTestId('ps-filter-select')).toHaveValue('Redis 高频面试题 30 问');

  await openFrame(page, 'results', { width: 390, source: 'Redis 高频面试题 30 问' });
  await expect(page.getByTestId('ps-row')).toHaveCount(2);
  await expect(page.getByTestId('ps-count')).toHaveText('2 张卡片');
  await expect(page.getByTestId('ps-scope')).toContainText('Redis 高频面试题 30 问');
  await expect(page.getByTestId('ps-filter-select')).toHaveValue('Redis 高频面试题 30 问');
});

test('S-02 the submit button keeps its exact footprint between steady and pending states at all capture widths', async ({ page }) => {
  for (const { width, scale } of [
    { width: 1280, scale: 1 },
    { width: 390, scale: 1 },
    { width: 390, scale: 1.25 },
    { width: 320, scale: 1.25 },
  ]) {
    await openFrame(page, 'entry', { width, scale });
    const entryBox = await page.getByTestId('ps-submit').boundingBox();
    const entryForm = await page.getByTestId('ps-form').boundingBox();
    const entryInput = await page.getByTestId('ps-input').boundingBox();
    await expect(page.getByTestId('ps-loading')).toBeHidden();
    await openFrame(page, 'loading', { width, scale });
    await expect(page.getByTestId('ps-loading')).toBeVisible();
    await expect(page.getByTestId('ps-submit')).toHaveText('搜索中');
    await expect(page.getByTestId('ps-live')).toHaveText('搜索中');
    const loadingBox = await page.getByTestId('ps-submit').boundingBox();
    expect(entryBox).not.toBeNull();
    expect(loadingBox).not.toBeNull();
    expect(Math.round(loadingBox!.width)).toBe(Math.round(entryBox!.width));
    expect(Math.round(loadingBox!.height)).toBe(Math.round(entryBox!.height));
    expect(Math.round(entryBox!.height)).toBe(44);
    const fontSize = await page.getByTestId('ps-submit').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(Math.abs(entryBox!.width - (4 * fontSize + (width <= 455 ? 24 : 32)))).toBeLessThanOrEqual(1);
    const loadingForm = await page.getByTestId('ps-form').boundingBox();
    expect(Math.round(loadingForm!.height)).toBe(Math.round(entryForm!.height));
    expect(Math.round(loadingForm!.width)).toBe(Math.round(entryForm!.width));
    if (width === 1280) expect(Math.round(entryInput!.width)).toBeGreaterThan(0);
    const animation = await page.getByTestId('ps-loading').evaluate((el) => getComputedStyle(el).animationName);
    expect(animation).toBe('none');

    await openFrame(page, 'results', { width, scale });
    const resultRow = await page.getByTestId('ps-row').first().boundingBox();
    await openFrame(page, 'loading', { width, scale });
    const loadingRow = await page.getByTestId('ps-row').first().boundingBox();
    expect(Math.round(loadingRow!.height)).toBe(Math.round(resultRow!.height));
    expect(Math.round(loadingRow!.width)).toBe(Math.round(resultRow!.width));
  }
});

test('S-06 long content fits 320/390 at 125% and the dark illustration uses the approved palette', async ({ page }) => {
  for (const width of [320, 390]) {
    for (const state of ['results', 'loading', 'edge', 'lesson', 'empty', 'error']) {
      await openFrame(page, state, { width, scale: 1.25 });
      const overflow = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        root: document.querySelector('[data-testid="sh-app"]')?.scrollWidth ?? 0,
      }));
      expect(overflow.scrollW, `${width} ${state}`).toBeLessThanOrEqual(overflow.clientW);
    }
  }
  await page.emulateMedia({ colorScheme: 'dark' });
  await openFrame(page, 'empty', { width: 1280 });
  const palette = await page.evaluate(() => {
    const art = document.querySelector('[data-testid="ps-art"]')!;
    const style = (selector: string, prop: string) => getComputedStyle(document.querySelector(selector)!).getPropertyValue(prop);
    return {
      background: getComputedStyle(art).backgroundColor,
      glow: style('[data-art="sky-glow"]', 'stop-color'),
      moonRim: style('[data-art="moon-rim"]', 'fill'),
      moonCenter: style('[data-art="moon-center"]', 'fill'),
      ridge1: style('[data-art="ridge-1"]', 'fill'),
      ridge2: style('[data-art="ridge-2"]', 'fill'),
      ridge3: style('[data-art="ridge-3"]', 'fill'),
      ridge4: style('[data-art="ridge-4"]', 'fill'),
      width: art.getBoundingClientRect().width,
    };
  });
  expect(palette.background).toBe('rgb(27, 35, 51)');
  expect(palette.glow).toBe('rgb(98, 117, 139)');
  expect(palette.moonRim).toBe('rgb(105, 123, 144)');
  expect(palette.moonCenter).toBe('rgb(32, 42, 57)');
  expect(palette.ridge1).toBe('rgb(87, 103, 131)');
  expect(palette.ridge2).toBe('rgb(62, 76, 98)');
  expect(palette.ridge3).toBe('rgb(59, 72, 96)');
  expect(palette.ridge4).toBe('rgb(59, 72, 93)');
  expect(Math.round(palette.width)).toBe(172);
});
