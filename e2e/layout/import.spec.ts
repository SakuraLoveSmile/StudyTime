import { expect, test } from '@playwright/test';

test('B-04 switches between URL and PDF without React input warnings', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', message => {
    if (/changing (?:an? )?(?:un)?controlled input to be/.test(message.text())) errors.push(message.text());
  });
  page.on('pageerror', error => errors.push(error.message));

  await page.goto('/dev/frames?state=import-link');
  const url = page.getByTestId('im-url');
  await url.fill('https://example.test/notes');
  await page.getByTestId('im-mode-pdf').click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('fixture'),
  });
  await page.getByTestId('im-mode-link').click();
  await expect(url).toHaveValue('https://example.test/notes');
  await page.getByTestId('im-mode-pdf').click();
  await expect(page.getByTestId('im-pdf-title')).toHaveText('notes.pdf');
  expect(errors).toEqual([]);
});

for (const phase of ['link', 'pdf', 'text', 'running', 'review', 'error']) {
  test(`S-27 import-${phase} fits the narrow viewport and hides elapsed times`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dev/frames?state=import-' + phase);
    await expect(page.getByTestId('im-log')).toHaveAttribute('data-phase', phase);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    if (['running', 'review', 'error'].includes(phase)) {
      const times = await page.getByTestId('im-log-time').all();
      expect(times.length).toBeGreaterThan(0);
      for (const time of times) await expect(time).toBeHidden();
    }
  });
}

test('S-13 shows completed-step times on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/dev/frames?state=import-running');
  await expect(page.getByTestId('im-log-time')).toHaveCount(3);
  await expect(page.getByTestId('im-log-time').first()).toBeVisible();
});

test('PD20 the draft edit footer hint keeps the P1-01 target 13px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const state of ['import-edit-open', 'import-edit-editing', 'import-edit-invalid']) {
    await page.goto(`/dev/frames?state=${state}`);
    const hint = page.getByTestId('ed-keys');
    await expect(hint).toBeVisible();
    expect(await hint.evaluate((element) => getComputedStyle(element).fontSize)).toBe('13px');
  }
});

test('P106-03 import-error browser action stays visible and wraps at 390 without ellipsis or overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/frames?state=import-error');
  const action = page.getByTestId('im-log-browser-action');
  await expect(action).toBeVisible();
  await expect(action).toHaveText('改用浏览器渲染');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const detail = page.getByTestId('im-log-detail');
  expect(await detail.evaluate((element) => getComputedStyle(element).flexWrap)).toBe('wrap');
  const metrics = await action.evaluate((element) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const panel = element.closest('[data-testid="im-log"]')!.getBoundingClientRect();
    const text = element.closest('[data-testid="im-log-detail"]')!.querySelector('[data-testid="im-log-detail-text"]')!.getBoundingClientRect();
    return {
      textOverflow: style.textOverflow,
      overflow: style.overflow,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      textTop: text.top,
      panelLeft: panel.left,
      panelRight: panel.right,
      panelTop: panel.top,
      panelBottom: panel.bottom,
      viewport: window.innerWidth,
    };
  });
  expect(metrics.textOverflow).not.toBe('ellipsis');
  expect(metrics.overflow).not.toBe('hidden');
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.top).toBeGreaterThan(metrics.textTop);
  expect(metrics.left).toBeGreaterThanOrEqual(metrics.panelLeft);
  expect(metrics.right).toBeLessThanOrEqual(metrics.panelRight);
  expect(metrics.top).toBeGreaterThanOrEqual(metrics.panelTop);
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.panelBottom);
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewport);
});
