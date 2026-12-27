import { expect, test, type Page } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cards, settings } from '../../src/lib/db/schema';
import { acquireSeedLock, releaseSeedLock, seedE2E, withE2EDb } from './seed';

test.setTimeout(120_000);

const MODEL_LIST: string[] = JSON.parse(readFileSync('src/lib/view/fixture/settings.json', 'utf8')).models17;

const SETTINGS_STOPS = [
  'st-theme-system', 'st-theme-light', 'st-theme-dark',
  'st-scale-standard', 'st-scale-medium', 'st-scale-large',
  'st-daily-minus', 'st-daily-new', 'st-daily-plus',
  'st-interval-60', 'st-interval-120', 'st-interval-240', 'st-interval-365',
  'st-model-id', 'st-model-fetch', 'st-model-select',
];
const NORMAL_STOPS = [...SETTINGS_STOPS, 'ex-backup', 'ex-anki', 'st-reset'];
const FAILED_STOPS = [...SETTINGS_STOPS, 'ex-backup', 'ex-anki', 'ex-retry', 'st-reset'];
const BUSY_STOPS = [...SETTINGS_STOPS, 'st-reset'];

async function domTabStops(page: Page): Promise<string[]> {
  return page.locator('[data-testid="st-page"]').evaluate((root) => Array.from(root.querySelectorAll<HTMLElement>('button, input, select'))
    .filter((element) => element.tabIndex >= 0 && !element.hasAttribute('disabled') && !element.closest('[hidden]'))
    .map((element) => element.dataset.testid ?? ''));
}

async function tabThrough(page: Page, count: number): Promise<string[]> {
  await page.getByTestId('st-theme-system').focus();
  const seen: string[] = [];
  for (let index = 0; index < count; index += 1) {
    if (index > 0) await page.keyboard.press('Tab');
    seen.push(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? ''));
  }
  return seen;
}

function exportResponseFor(kind: 'backup' | 'csv', bytes = Buffer.from([80, 75, 3, 4])) {
  const backup = kind === 'backup';
  const digest = createHash('sha256').update(bytes).digest('hex');
  return {
    status: 200,
    headers: {
      'Content-Type': backup ? 'application/zip' : 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${backup ? 'shixi-backup-20261217T000000Z.zip' : 'shixi-anki-20261217T000000Z.csv'}"`,
      'X-Shixi-Bytes': String(bytes.byteLength),
      'X-Shixi-SHA256': digest,
      'Cache-Control': 'private, no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
    },
    body: bytes,
  };
}

test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

function addNewCards(count: number) {
  withE2EDb((db) => {
    const base = db.select().from(cards).all().find((card) => card.status === 'adopted' && card.state === 0);
    if (!base) throw new Error('no seeded new card');
    for (let i = 0; i < count; i += 1) {
      db.insert(cards).values({
        ...base,
        id: randomUUID(),
        idx: base.idx + i + 1,
        followupKey: null,
      }).run();
    }
  });
}

function storedSettings() {
  return withE2EDb((db) => db.select().from(settings).all().find((row) => row.id === 1));
}

async function waitSaved(page: Page) {
  await expect(page.getByTestId('st-status')).toHaveText('已保存');
}

test('B-ST-02 theme persists across reload and both manual overrides beat system', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByTestId('st-page')).toBeVisible();
  await expect(page.locator('[data-testid="sh-nav-item"][data-target="settings"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');

  await page.getByTestId('st-theme-light').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await waitSaved(page);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="st-page"]')!).color))
    .toBe('rgb(23, 28, 57)');

  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByTestId('st-theme-dark').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await waitSaved(page);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="st-page"]')!).color))
    .toBe('rgb(241, 243, 255)');

  await page.getByTestId('st-theme-system').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  await waitSaved(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="st-page"]')!).color))
    .toBe('rgb(241, 243, 255)');
});

test('B-ST-03 font scale applies immediately and persists across reload', async ({ page }) => {
  await page.goto('/settings');
  await page.getByTestId('st-scale-medium').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-scale')))
    .toBe('1.15');
  await waitSaved(page);
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-scale')))
    .toBe('1.15');
  await expect(page.getByTestId('st-scale-medium')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('st-scale-large').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-scale')))
    .toBe('1.25');
  await waitSaved(page);
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-scale')))
    .toBe('1.25');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(0);

  await page.getByTestId('st-scale-standard').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-scale')))
    .toBe('');
  await waitSaved(page);
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-scale')))
    .toBe('');
  await expect(page.getByTestId('st-scale-standard')).toHaveAttribute('aria-pressed', 'true');
});

test('B-ST-04 saves the daily limit, updates today and the shell badge, and rejects invalid input', async ({ page }) => {
  addNewCards(30);
  await page.goto('/settings');
  await expect(page.getByTestId('st-daily-hint')).toHaveText('今日可学 20 张新卡，另有 18 张待复习。');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('38');

  const input = page.getByTestId('st-daily-new');
  await input.fill('30');
  await input.press('Enter');
  await waitSaved(page);
  await expect(input).toHaveValue('30');
  await expect(page.getByTestId('st-daily-hint')).toHaveText('今日可学 30 张新卡，另有 18 张待复习。');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('48');
  expect(storedSettings()?.dailyNewLimit).toBe(30);

  await page.goto('/');
  await expect(page.getByTestId('td-title')).toHaveText('今天有 48 张卡片该复习了');

  await page.goto('/settings');
  for (const value of ['0', '4', '101', '20.5', '']) {
    await input.fill(value);
    await input.blur();
    await expect(page.getByTestId('st-daily-err')).toBeVisible();
    await expect(page.getByTestId('st-daily-err')).toHaveText('请输入 5 到 100 之间的整数。');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('st-status')).toHaveText('有更改未保存');
    await expect(page.getByTestId('st-daily-hint')).toHaveText('今日可学 30 张新卡，另有 18 张待复习。');
    await expect(page.getByTestId('sh-nav-badge')).toHaveText('48');
    expect(storedSettings()?.dailyNewLimit).toBe(30);
    await input.press('Escape');
    await expect(input).toHaveValue('30');
    await expect(page.getByTestId('st-daily-err')).toBeHidden();
    await expect(input).toHaveAttribute('aria-invalid', 'false');
  }

  await input.fill('100');
  await input.press('Enter');
  await waitSaved(page);
  await expect(page.getByTestId('st-daily-plus')).toBeDisabled();
  await expect(page.getByTestId('st-daily-hint')).toHaveText('今日可学 35 张新卡，另有 18 张待复习。');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('53');

  await input.fill('5');
  await input.press('Enter');
  await waitSaved(page);
  await expect(page.getByTestId('st-daily-minus')).toBeDisabled();
  await expect(page.getByTestId('st-daily-hint')).toHaveText('今日可学 5 张新卡，另有 18 张待复习。');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('23');
});

test('B-ST-05 lowering the max interval leaves card due dates alone and clamps the next rating', async ({ page }) => {
  const snapshot = () => withE2EDb((db) => db.select().from(cards).all().map((card) => ({
    id: card.id, due: card.due, scheduledDays: card.scheduledDays, learningSteps: card.learningSteps,
  })));
  const before = snapshot();
  await page.goto('/settings');
  await page.getByTestId('st-interval-120').click();
  await waitSaved(page);
  await expect(page.getByTestId('st-interval-120')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => storedSettings()?.maxIntervalDays).toBe(120);
  expect(snapshot()).toEqual(before);

  const cardId = withE2EDb((db) => {
    const card = db.select().from(cards).all().find((row) => row.status === 'adopted' && row.state === 2)!;
    db.$client.prepare(
      'update cards set due = ?, stability = 365, scheduled_days = 365, learning_steps = 9, state = 2, reps = 5 where id = ?',
    ).run('2020-01-01T00:00:00.000Z', card.id);
    return card.id;
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-prog-text')).toContainText('第 1 / 23 张');
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="4"]').click();
  await expect.poll(() => withE2EDb((db) =>
    db.select().from(cards).all().find((row) => row.id === cardId)?.scheduledDays)).toBe(120);
  const scheduled = withE2EDb((db) => db.select().from(cards).all().find((row) => row.id === cardId)!);
  expect(scheduled.learningSteps).toBe(7);
  expect(new Date(scheduled.due!).getTime() - Date.now()).toBeGreaterThan(119 * 86_400_000);
  expect(new Date(scheduled.due!).getTime() - Date.now()).toBeLessThan(121 * 86_400_000);
});

test('B-ST-06 B-ST-07 model input, blank validation, fetch success/failure, select sync and reset invalidation', async ({ page }) => {
  let pendingGate: (() => void) | null = null;
  let mode: 'ok' | 'fail' | 'pending' = 'ok';
  let fetchCount = 0;
  await page.route('**/api/settings/models', async (route) => {
    fetchCount += 1;
    if (mode === 'fail') {
      await route.fulfill({ status: 502, json: { ok: false, error: 'fetchFailed' } });
      return;
    }
    if (mode === 'pending') {
      await new Promise<void>((resolve) => { pendingGate = resolve; });
    }
    await route.fulfill({ json: { ok: true, models: MODEL_LIST } });
  });

  await page.goto('/settings');
  const input = page.getByTestId('st-model-id');
  const select = page.getByTestId('st-model-select');
  const fetchButton = page.getByTestId('st-model-fetch');
  const hint = page.getByTestId('st-model-hint');

  await input.fill('custom/model');
  await input.press('Enter');
  await waitSaved(page);
  await expect.poll(() => storedSettings()?.modelId).toBe('custom/model');
  await expect(select).toHaveValue('custom/model');
  expect(await select.locator('option').allTextContents()).toEqual(['custom/model', 'group/token-plan', 'auto/qwen4-max']);

  await input.fill('   ');
  await input.blur();
  await expect(page.getByTestId('st-model-err')).toBeVisible();
  await expect(page.getByTestId('st-model-err')).toHaveText('请输入有效的模型 ID。');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('st-status')).toHaveText('有更改未保存');
  expect(storedSettings()?.modelId).toBe('custom/model');
  await input.press('Escape');
  await expect(input).toHaveValue('custom/model');
  await expect(page.getByTestId('st-model-err')).toBeHidden();

  mode = 'pending';
  await fetchButton.click();
  await expect(fetchButton).toHaveText('获取中…');
  await expect(fetchButton).toBeDisabled();
  await expect(fetchButton).toHaveAttribute('aria-busy', 'true');
  await expect(fetchButton).toHaveAttribute('aria-disabled', 'true');
  await expect(select).toBeDisabled();
  await expect(hint).toHaveAttribute('data-state', 'fetching');
  await expect(hint).toHaveText('正在获取可用模型…');
  await expect.poll(() => fetchCount).toBe(1);
  await expect.poll(() => pendingGate !== null).toBe(true);
  await fetchButton.dispatchEvent('click');
  expect(fetchCount).toBe(1);
  (pendingGate as (() => void) | null)?.();
  await expect(hint).toHaveAttribute('data-state', 'loaded');
  await expect(hint).toHaveText('已获取 17 个可用模型');
  await expect(fetchButton).toBeEnabled();
  await expect(select).toBeEnabled();
  await expect(select).toHaveValue('custom/model');
  expect(await select.locator('option').allTextContents()).toEqual(['custom/model', ...MODEL_LIST]);
  expect(storedSettings()?.modelId).toBe('custom/model');

  await select.selectOption('gemini-2.5-pro');
  await waitSaved(page);
  await expect(input).toHaveValue('gemini-2.5-pro');
  await expect(select).toHaveValue('gemini-2.5-pro');
  expect(storedSettings()?.modelId).toBe('gemini-2.5-pro');

  const optionsBeforeFail = await select.locator('option').allTextContents();
  mode = 'fail';
  await fetchButton.click();
  await expect(hint).toHaveAttribute('data-state', 'error');
  await expect(hint).toHaveText('获取模型列表失败，请检查网关与密钥。');
  await expect(input).toHaveValue('gemini-2.5-pro');
  await expect(select).toHaveValue('gemini-2.5-pro');
  expect(await select.locator('option').allTextContents()).toEqual(optionsBeforeFail);
  await expect(fetchButton).toBeEnabled();

  mode = 'pending';
  pendingGate = null;
  await fetchButton.click();
  await expect(fetchButton).toBeDisabled();
  await expect(hint).toHaveAttribute('data-state', 'fetching');
  await expect.poll(() => pendingGate !== null).toBe(true);
  await page.getByTestId('st-reset').click();
  await expect(page.getByTestId('st-status')).toHaveText('已恢复默认');
  await expect(input).toHaveValue('group/token-plan');
  await expect(select).toHaveValue('group/token-plan');
  expect(await select.locator('option').allTextContents()).toEqual(['group/token-plan', 'auto/qwen4-max']);
  expect(storedSettings()).toMatchObject({ theme: 'system', fontScale: 1, dailyNewLimit: 20, maxIntervalDays: 365, modelId: null });
  (pendingGate as (() => void) | null)?.();
  await page.waitForTimeout(150);
  await expect(input).toHaveValue('group/token-plan');
  expect(await select.locator('option').allTextContents()).toEqual(['group/token-plan', 'auto/qwen4-max']);
  await expect(hint).toHaveAttribute('data-state', 'idle');
  await expect(hint).toBeHidden();
});

test('B-ST-08 reset restores all five defaults, clears drafts/errors, updates DOM and persists', async ({ page }) => {
  addNewCards(30);
  await page.goto('/settings');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('38');
  await page.getByTestId('st-theme-dark').click();
  await waitSaved(page);
  await page.getByTestId('st-scale-medium').click();
  await waitSaved(page);
  const input = page.getByTestId('st-daily-new');
  await input.fill('5');
  await input.press('Enter');
  await waitSaved(page);
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('23');
  await page.getByTestId('st-interval-120').click();
  await waitSaved(page);
  await page.getByTestId('st-model-id').fill('auto/qwen4-max');
  await page.getByTestId('st-model-id').blur();
  await waitSaved(page);

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-scale'))).toBe('1.15');
  await expect(page.getByTestId('st-daily-new')).toHaveValue('5');
  await expect(page.getByTestId('st-interval-120')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('st-model-select')).toHaveValue('auto/qwen4-max');

  await page.getByTestId('st-reset').click();
  await expect(page.getByTestId('st-status')).toHaveText('已恢复默认');
  await expect(page.getByTestId('st-feedback')).toHaveText('已恢复默认');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-scale'))).toBe('');
  await expect(page.getByTestId('st-theme-system')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('st-scale-standard')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('st-daily-new')).toHaveValue('20');
  await expect(page.getByTestId('st-daily-hint')).toHaveText('今日可学 20 张新卡，另有 18 张待复习。');
  await expect(page.getByTestId('st-interval-365')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('st-model-id')).toHaveValue('group/token-plan');
  await expect(page.getByTestId('st-model-select')).toHaveValue('group/token-plan');
  expect(await page.getByTestId('st-model-select').locator('option').allTextContents())
    .toEqual(['group/token-plan', 'auto/qwen4-max']);
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('38');
  expect(storedSettings()).toMatchObject({ theme: 'system', fontScale: 1, dailyNewLimit: 20, maxIntervalDays: 365, modelId: null });
  await expect(page.getByTestId('st-feedback')).toHaveText('', { timeout: 4000 });

  await page.reload();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  await expect(page.getByTestId('st-daily-new')).toHaveValue('20');
  await expect(page.getByTestId('st-model-id')).toHaveValue('group/token-plan');
  await expect(page.getByTestId('st-status')).toHaveText('更改自动保存');
});

test('B-ST-09 keyboard radio groups, Enter activation and tab order work', async ({ page }) => {
  await page.goto('/settings');
  await page.getByTestId('st-theme-system').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('st-theme-light')).toBeFocused();
  await expect(page.getByTestId('st-theme-light')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('st-theme-system')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('st-theme-dark')).toBeFocused();

  const medium = page.getByTestId('st-scale-medium');
  await medium.focus();
  await page.keyboard.press('Enter');
  await expect(medium).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-scale'))).toBe('1.15');

  const interval = page.getByTestId('st-interval-365');
  await interval.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('st-interval-60')).toBeFocused();
  await expect(page.getByTestId('st-interval-60')).toHaveAttribute('aria-pressed', 'true');

  // P1-07 HANDOFF §4.2: DOM order and real Tab order both follow the fixed Settings order.
  expect(await domTabStops(page)).toEqual(NORMAL_STOPS);
  expect(NORMAL_STOPS.filter((id) => !id.startsWith('ex-'))).toEqual([...SETTINGS_STOPS, 'st-reset']);
  expect(await page.getByTestId('ex-retry').count()).toBe(1);
  expect(await page.getByTestId('ex-retry').isHidden()).toBe(true);
  expect(await tabThrough(page, NORMAL_STOPS.length)).toEqual(NORMAL_STOPS);
  expect(await tabThrough(page, NORMAL_STOPS.length)).not.toContain('ex-retry');
});

function expectedExportStops(
  phase: 'entry' | 'busy' | 'done' | 'fail',
  options: { limit?: 5 | 100; fetching?: boolean } = {},
): string[] {
  const base = SETTINGS_STOPS.filter((id) => {
    if (options.limit === 5 && id === 'st-daily-minus') return false;
    if (options.limit === 100 && id === 'st-daily-plus') return false;
    if (options.fetching && (id === 'st-model-fetch' || id === 'st-model-select')) return false;
    return true;
  });
  if (phase === 'busy') return [...base, 'st-reset'];
  const stops = [...base, 'ex-backup', 'ex-anki'];
  if (phase === 'fail') stops.push('ex-retry');
  stops.push('st-reset');
  return stops;
}

test('P1-07 Settings Tab section covers backup and CSV normal, success, failure and busy with hidden retry unreachable', async ({ page }) => {
  const route = '**/api/exports/**';
  let mode: 'fail' | 'ok' | 'holdOk' = 'ok';
  let release: (() => void) | null = null;
  await page.route(route, async (request) => {
    const kind = request.request().url().endsWith('/csv') ? 'csv' : 'backup';
    if (mode === 'fail') {
      await request.fulfill({ status: 500, json: { code: 'EXPORT_FAILED' } });
      return;
    }
    if (mode === 'holdOk') {
      await new Promise<void>((resolve) => { release = resolve; });
      await request.fulfill(exportResponseFor(kind));
      return;
    }
    await request.fulfill(exportResponseFor(kind));
  });

  for (const kind of ['backup', 'csv'] as const) {
    mode = 'ok';
    await page.goto('/settings');
    await expect(page.getByTestId('ex-section')).toBeVisible();
    expect(await domTabStops(page)).toEqual(NORMAL_STOPS);
    expect(await page.getByTestId('ex-retry').isHidden()).toBe(true);
    expect(await tabThrough(page, NORMAL_STOPS.length)).toEqual(NORMAL_STOPS);
    const initiator = page.getByTestId(kind === 'backup' ? 'ex-backup' : 'ex-anki');
    const other = page.getByTestId(kind === 'backup' ? 'ex-anki' : 'ex-backup');

    mode = 'holdOk';
    await initiator.click();
    await expect(initiator).toBeDisabled();
    await expect(other).toBeDisabled();
    await expect(initiator).toHaveText('导出中…');
    await expect(other).toHaveText(kind === 'backup' ? '导出 Anki CSV' : '导出备份');
    await expect(page.getByTestId('ex-retry')).toBeHidden();
    expect(await domTabStops(page)).toEqual(BUSY_STOPS);
    const busySeen = await tabThrough(page, BUSY_STOPS.length);
    expect(busySeen).toEqual(BUSY_STOPS);
    expect(busySeen).not.toContain('ex-backup');
    expect(busySeen).not.toContain('ex-anki');
    expect(busySeen).not.toContain('ex-retry');
    await expect.poll(() => release !== null).toBe(true);
    (release as (() => void) | null)?.();
    release = null;
    await expect(page.getByTestId('ex-status')).toContainText('导出完成');
    await expect(page.getByTestId('ex-retry')).toBeHidden();
    expect(await domTabStops(page)).toEqual(NORMAL_STOPS);
    expect(await tabThrough(page, NORMAL_STOPS.length)).toEqual(NORMAL_STOPS);

    mode = 'fail';
    await initiator.click();
    await expect(page.getByTestId('ex-status')).toContainText('导出失败');
    await expect(page.getByTestId('ex-retry')).toBeVisible();
    expect(await domTabStops(page)).toEqual(FAILED_STOPS);
    const failedSeen = await tabThrough(page, FAILED_STOPS.length);
    expect(failedSeen).toEqual(FAILED_STOPS);
    expect(failedSeen.indexOf('ex-retry')).toBe(failedSeen.indexOf('ex-anki') + 1);
    expect(failedSeen.indexOf('st-reset')).toBe(failedSeen.indexOf('ex-retry') + 1);
  }
});

test('P1-07 daily limit endpoints composed with model fetching keep both export kinds in the fixed tab order', async ({ page }) => {
  let modelRelease: (() => void) | null = null;
  await page.route('**/api/settings/models', async (route) => {
    await new Promise<void>((resolve) => { modelRelease = resolve; });
    await route.fulfill({ json: { ok: true, models: MODEL_LIST } });
  });
  let exportRelease: (() => void) | null = null;
  let exportMode: 'holdOk' | 'fail' = 'holdOk';
  await page.route('**/api/exports/**', async (route) => {
    const kind = route.request().url().endsWith('/csv') ? 'csv' : 'backup';
    if (exportMode === 'fail') {
      await route.fulfill({ status: 500, json: { code: 'EXPORT_FAILED' } });
      return;
    }
    await new Promise<void>((resolve) => { exportRelease = resolve; });
    await route.fulfill(exportResponseFor(kind));
  });

  let currentLimit = 20;
  for (const limit of [5, 100] as const) {
    for (const kind of ['backup', 'csv'] as const) {
      await page.goto('/settings');
      if (currentLimit !== limit) {
        const dailyInput = page.getByTestId('st-daily-new');
        await dailyInput.fill(String(limit));
        await dailyInput.press('Enter');
        await waitSaved(page);
        currentLimit = limit;
      }
      await expect(page.getByTestId(limit === 5 ? 'st-daily-minus' : 'st-daily-plus')).toBeDisabled();
      await expect(page.getByTestId(limit === 5 ? 'st-daily-plus' : 'st-daily-minus')).toBeEnabled();
      await page.getByTestId('st-model-fetch').click();
      await expect(page.getByTestId('st-model-fetch')).toBeDisabled();
      await expect(page.getByTestId('st-model-select')).toBeDisabled();

      const entry = expectedExportStops('entry', { limit, fetching: true });
      expect(entry).toHaveLength(16);
      expect(await domTabStops(page)).toEqual(entry);
      expect(await tabThrough(page, entry.length)).toEqual(entry);
      const initiator = page.getByTestId(kind === 'backup' ? 'ex-backup' : 'ex-anki');
      const other = page.getByTestId(kind === 'backup' ? 'ex-anki' : 'ex-backup');

      exportMode = 'holdOk';
      await initiator.click();
      await expect(initiator).toBeDisabled();
      await expect(other).toBeDisabled();
      const busy = expectedExportStops('busy', { limit, fetching: true });
      expect(busy).toHaveLength(14);
      expect(await domTabStops(page)).toEqual(busy);
      expect(await tabThrough(page, busy.length)).toEqual(busy);
      await expect.poll(() => exportRelease !== null).toBe(true);
      (exportRelease as (() => void) | null)?.();
      exportRelease = null;
      await expect(page.getByTestId('ex-status')).toContainText('导出完成');
      const done = expectedExportStops('done', { limit, fetching: true });
      expect(done).toHaveLength(16);
      expect(await domTabStops(page)).toEqual(done);
      expect(await tabThrough(page, done.length)).toEqual(done);

      exportMode = 'fail';
      await initiator.click();
      await expect(page.getByTestId('ex-status')).toContainText('导出失败');
      await expect(page.getByTestId('ex-retry')).toBeVisible();
      const failed = expectedExportStops('fail', { limit, fetching: true });
      expect(failed).toHaveLength(17);
      expect(await domTabStops(page)).toEqual(failed);
      const failedSeen = await tabThrough(page, failed.length);
      expect(failedSeen).toEqual(failed);
      expect(failedSeen.indexOf('ex-retry')).toBe(failedSeen.indexOf('ex-anki') + 1);
      expect(failedSeen.indexOf('st-reset')).toBe(failedSeen.indexOf('ex-retry') + 1);

      (modelRelease as (() => void) | null)?.();
      modelRelease = null;
      await page.waitForTimeout(50);
    }
  }
});
