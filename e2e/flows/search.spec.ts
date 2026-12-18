import { expect, test, type Page } from '@playwright/test';
import { acquireSeedLock, releaseSeedLock, seedE2E, withE2EDb } from './seed';

test.setTimeout(120_000);

test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

interface SeedSource {
  id: string;
  title: string;
  kind?: 'web' | 'pdf' | 'text';
  createdAt?: string;
}

interface SeedCard {
  id: string;
  sourceId: string;
  title: string;
  answer: string;
  pts?: string[];
  deep?: string;
  idx?: number;
  status?: 'pending' | 'adopted' | 'discarded';
  createdAt?: string;
  deletedAt?: string | null;
}

function seedSearch(sources: SeedSource[], cards: SeedCard[]): void {
  withE2EDb((db) => {
    const sql = db.$client;
    for (const source of sources) {
      sql.prepare(`INSERT INTO sources (id, kind, title, status, created_at)
        VALUES (?, ?, ?, 'ready', ?)
        ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, title = excluded.title, created_at = excluded.created_at`)
        .run(source.id, source.kind ?? 'web', source.title, source.createdAt ?? '2026-12-10T09:00:00.000Z');
      sql.prepare("INSERT OR IGNORE INTO lesson_sections (id, source_id, idx, title) VALUES (?, ?, 1, 'Search section')")
        .run(`sec-${source.id}`, source.id);
      sql.prepare('INSERT OR IGNORE INTO lessons (source_id, summary) VALUES (?, ?)')
        .run(source.id, JSON.stringify(['Summary one', 'Summary two', 'Summary three']));
    }
    for (const card of cards) {
      sql.prepare(`INSERT OR REPLACE INTO cards (
          id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind,
          quote, quote_verified, where_kind, status, created_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', 1, 'qa', '', 0, 'page', ?, ?, ?)`)
        .run(
          card.id,
          card.sourceId,
          `sec-${card.sourceId}`,
          card.idx ?? 1,
          card.title,
          card.answer,
          JSON.stringify(card.pts ?? [card.answer]),
          card.deep ?? card.answer,
          card.status ?? 'adopted',
          card.createdAt ?? '2026-12-10T09:00:00.000Z',
          card.deletedAt ?? null,
        );
    }
  });
}

function jsonHit(overrides: Record<string, unknown> = {}) {
  return {
    cardId: 'race-1',
    sourceId: 'race-source',
    sourceTitle: 'Race source',
    sourceKind: 'web',
    sourceImportedAt: '2026-12-01T09:00:00.000Z',
    title: 'Race result',
    excerpt: 'Race excerpt',
    answerTab: 'one',
    ...overrides,
  };
}

async function searchFor(page: Page, query: string): Promise<void> {
  const input = page.getByTestId('ps-input');
  await input.fill(query);
}

test('B-01 B-03 B-06 B-07 searches, filters, opens the exact card and returns with focus/context', async ({ page }) => {
  const QUERY = 'zqxalpha';
  seedSearch(
    [
      { id: 'search-s1', title: 'Search Cache Notes', kind: 'web' },
      { id: 'search-s2', title: 'Search Other Notes', kind: 'text' },
    ],
    [
      { id: 'search-c1', sourceId: 'search-s1', idx: 1, title: `${QUERY} cache alpha`, answer: `${QUERY} answer alpha`, pts: [`${QUERY} point alpha`], createdAt: '2026-12-11T09:00:03.000Z' },
      { id: 'search-c2', sourceId: 'search-s1', idx: 2, title: `Header ${QUERY} beta`, answer: `Second ${QUERY} answer`, createdAt: '2026-12-11T09:00:02.000Z' },
      { id: 'search-c3', sourceId: 'search-s2', idx: 1, title: `Other ${QUERY} gamma`, answer: `Gamma ${QUERY} answer`, createdAt: '2026-12-11T09:00:01.000Z' },
    ],
  );
  await page.goto('/library');
  await expect(page.getByTestId('ps-form')).toBeVisible();
  let requests = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/search')) requests += 1;
  });

  await searchFor(page, QUERY);
  const rows = page.getByTestId('ps-row');
  await expect(rows).toHaveCount(3, { timeout: 10_000 });
  await expect(page.getByTestId('ps-count')).toHaveText('3 张卡片');
  expect(await rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-card')))).toEqual(['search-c1', 'search-c2', 'search-c3']);
  expect(await rows.first().getByTestId('ps-highlight').allTextContents()).toEqual([QUERY, QUERY]);
  expect(requests).toBe(1);

  const option = page.getByTestId('ps-filter-option').filter({ hasText: 'Search Cache Notes' });
  await option.click();
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId('ps-scope')).toContainText('Search Cache Notes');
  await expect(page.getByTestId('ps-count')).toHaveText('2 张卡片');
  await expect(page.getByTestId('ps-input')).toHaveValue(QUERY);
  expect(requests).toBe(1);

  const input = page.getByTestId('ps-input');
  await input.focus();
  await page.keyboard.press('ArrowDown');
  await expect(rows.first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(input).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(/\/lesson\//);
  const lessonUrl = new URL(page.url());
  expect(lessonUrl.searchParams.get('card')).toBe('search-c2');
  expect(lessonUrl.searchParams.get('token')).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  expect(lessonUrl.search).not.toContain(QUERY);
  await expect(page.getByTestId('ps-back')).toBeVisible();
  const target = page.locator('[data-testid="ls-card"][data-search-target="true"]');
  await expect(target).toHaveAttribute('data-card', 'search-c2');
  await expect(target.getByTestId('ps-target-badge')).toHaveText('搜索定位');
  await expect(page.getByTestId('ps-located')).toHaveText('已定位到第 2 张');
  await expect(page.getByTestId('ls-card')).toHaveCount(2);
  await expect(page.locator('[data-testid="ls-card"][data-open="true"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="ls-card"][data-card="search-c1"]')).toHaveAttribute('data-open', 'false');
  await expect(target.getByTestId('ls-card-head')).toBeFocused();
  expect(await target.getByTestId('ps-highlight').count()).toBeGreaterThanOrEqual(2);
  expect(await page.locator('[data-testid="ls-card"][data-card="search-c1"] [data-testid="ps-highlight"]').count()).toBe(0);

  const head = target.getByTestId('ls-card-head');
  await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await expect(target.getByTestId('ps-target-badge')).toBeVisible();
  await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  await expect(head).toBeFocused();

  const historyBefore = await page.evaluate(() => window.history.length);
  await page.getByTestId('ps-back').click();
  await expect(page).toHaveURL('/library');
  await expect(page.getByTestId('ps-input')).toHaveValue(QUERY);
  await expect(page.getByTestId('ps-scope')).toContainText('Search Cache Notes');
  await expect(page.getByTestId('ps-row')).toHaveCount(2);
  await expect(page.locator('[data-testid="ps-row"][data-card="search-c2"]')).toBeFocused();
  expect(await page.evaluate(() => window.history.length)).toBeLessThanOrEqual(historyBefore);
});

test('B-01 IME composition waits for commit and does not submit on composing Enter', async ({ page }) => {
  const QUERY = 'zqximeword';
  seedSearch([{ id: 'ime-s', title: 'IME source' }], [
    { id: 'ime-c', sourceId: 'ime-s', title: `${QUERY} question`, answer: `${QUERY} answer` },
  ]);
  let posts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/search')) posts += 1;
  });
  await page.goto('/library');
  const input = page.getByTestId('ps-input');
  await input.click();
  await input.evaluate((el, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    setter.call(el, value);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, isComposing: true, inputType: 'insertCompositionText' }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, isComposing: true }));
  }, QUERY);
  await page.waitForTimeout(350);
  expect(posts).toBe(0);
  await expect(page.getByTestId('ps-row')).toHaveCount(0);
  await input.evaluate((el, value) => {
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: value }));
  }, QUERY);
  await expect(page.getByTestId('ps-row')).toHaveCount(1, { timeout: 10_000 });
  expect(posts).toBe(1);
  await expect(page.getByTestId('ps-input')).toHaveValue(QUERY);
});

test('B-02 a late stale response or clear cannot update the latest presentation', async ({ page }) => {
  await page.route('**/api/search', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as { query?: string };
    if (body.query === 'slowquery') {
      await new Promise((resolve) => setTimeout(resolve, 650));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ hits: [jsonHit({ cardId: 'slow-card', title: 'Slow result' })] }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ hits: [jsonHit({ cardId: 'fast-card', title: 'Fast result' })] }) });
  });
  await page.goto('/library');
  await searchFor(page, 'slowquery');
  await page.waitForTimeout(300);
  await searchFor(page, 'fastquery');
  await expect(page.getByTestId('ps-row')).toHaveCount(1, { timeout: 10_000 });
  await expect(page.getByTestId('ps-row')).toHaveAttribute('data-card', 'fast-card');
  await page.waitForTimeout(750);
  await expect(page.getByTestId('ps-row')).toHaveCount(1);
  await expect(page.getByTestId('ps-row')).toHaveAttribute('data-card', 'fast-card');
  await expect(page.getByTestId('ps-count')).toHaveText('1 张卡片');

  await searchFor(page, 'slowquery');
  await page.waitForTimeout(300);
  await page.getByTestId('ps-clear').click();
  await expect(page.getByTestId('ps-input')).toHaveValue('');
  await expect(page.getByTestId('ps-row')).toHaveCount(0);
  await expect(page.locator('[data-testid="lb-group"]').first()).toBeVisible();
  await page.waitForTimeout(750);
  await expect(page.getByTestId('ps-row')).toHaveCount(0);
});

test('B-04 duplicate source titles stay separate across desktop, compact select and scope', async ({ page }) => {
  const QUERY = 'zqxdupe';
  const stamp = '2026-12-16T02:05:00.000Z';
  seedSearch(
    [
      { id: 'dupe-a', title: '缓存笔记', kind: 'pdf', createdAt: stamp },
      { id: 'dupe-b', title: '缓存笔记', kind: 'text', createdAt: stamp },
    ],
    [
      { id: 'dupe-card-a', sourceId: 'dupe-a', title: `${QUERY} A`, answer: 'A answer', createdAt: '2026-12-15T09:00:00.000Z' },
      { id: 'dupe-card-b', sourceId: 'dupe-b', title: `${QUERY} B`, answer: 'B answer', createdAt: '2026-12-14T09:00:00.000Z' },
    ],
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/library');
  await searchFor(page, QUERY);
  await expect(page.getByTestId('ps-row')).toHaveCount(2, { timeout: 10_000 });
  const options = page.getByTestId('ps-filter-option');
  await expect(options).toHaveCount(3);
  const labels = await options.evaluateAll((els) => els.slice(1).map((el) => el.getAttribute('data-source') ?? ''));
  expect(labels[0]).not.toBe(labels[1]);
  expect(labels[0]).toContain('PDF');
  expect(labels[1]).toContain('文本');
  await expect(page.getByTestId('ps-filter')).toBeVisible();
  await expect(page.getByTestId('ps-filter-compact')).toBeHidden();

  await options.filter({ hasText: labels[0]! }).click();
  await expect(page.getByTestId('ps-row')).toHaveCount(1);
  await expect(page.getByTestId('ps-row')).toHaveAttribute('data-card', 'dupe-card-a');
  await expect(page.getByTestId('ps-scope')).toContainText(labels[0]!);

  await options.filter({ hasText: labels[1]! }).click();
  await expect(page.getByTestId('ps-row')).toHaveAttribute('data-card', 'dupe-card-b');
  await expect(page.getByTestId('ps-scope')).toContainText(labels[1]!);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('ps-filter')).toBeHidden();
  await expect(page.getByTestId('ps-filter-compact')).toBeVisible();
  const select = page.getByTestId('ps-filter-select');
  const selectLabels = await select.locator('option').allTextContents();
  expect(selectLabels.slice(1).sort()).toEqual([...labels].sort());
  await select.selectOption({ label: labels[0]! });
  await expect(page.getByTestId('ps-row')).toHaveAttribute('data-card', 'dupe-card-a');
  await expect(page.getByTestId('ps-scope')).toContainText(labels[0]!);
  await select.selectOption({ label: labels[1]! });
  await expect(page.getByTestId('ps-row')).toHaveAttribute('data-card', 'dupe-card-b');
  await page.getByTestId('ps-reset').click();
  await expect(page.getByTestId('ps-row')).toHaveCount(2);
  await expect(page.getByTestId('ps-input')).toHaveValue(QUERY);
  await expect(select).toBeFocused();

  withE2EDb((db) => {
    db.$client.prepare(`INSERT INTO sources (id, kind, title, status, created_at) VALUES ('dupe-c', 'pdf', '缓存笔记', 'ready', ?)`)
      .run('2026-12-16T02:05:20.000Z');
    db.$client.prepare("INSERT INTO lesson_sections (id, source_id, idx, title) VALUES ('sec-dupe-c', 'dupe-c', 1, 'Search section')").run();
    db.$client.prepare(`INSERT INTO cards (
        id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind, quote, quote_verified, where_kind, status, created_at
      ) VALUES ('dupe-card-c', 'dupe-c', 'sec-dupe-c', 1, ?, 'C answer', '[]', 'C deep', '[]', 1, 'qa', '', 0, 'page', 'adopted', ?)`)
      .run(`${QUERY} C`, '2026-12-13T09:00:00.000Z');
  });
  await page.reload();
  await searchFor(page, QUERY);
  await expect(page.getByTestId('ps-row')).toHaveCount(3, { timeout: 10_000 });
  const selectLabels2 = await page.getByTestId('ps-filter-select').locator('option').allTextContents();
  const pdfLabels = selectLabels2.filter((label) => label.includes('PDF'));
  expect(pdfLabels).toHaveLength(2);
  expect(pdfLabels.map((label) => label.trim()).every((label) => label.endsWith('（1）') || label.endsWith('（2）'))).toBe(true);
  expect(new Set(pdfLabels).size).toBe(2);
  const labelForA = pdfLabels.find((label) => label.includes('（1）'))!;
  await page.getByTestId('ps-filter-select').selectOption({ label: labelForA });
  const visibleCards = await page.getByTestId('ps-row').evaluateAll((els) => els.map((el) => el.getAttribute('data-card')));
  expect(visibleCards).toEqual(['dupe-card-a']);
});

test('B-05 failures are recoverable, recovery actions cannot hit a new draft and repeated submits dedupe', async ({ page }) => {
  const hitFor = (query: string) => jsonHit({ cardId: `card-${query}`, title: `${query} result`, excerpt: `${query} excerpt` });
  let calls = 0;
  const seen: string[] = [];
  await page.route('**/api/search', async (route) => {
    calls += 1;
    const body = JSON.parse(route.request().postData() ?? '{}') as { query?: string };
    const query = body.query ?? '';
    seen.push(query);
    if (query === 'failquery' && seen.filter((entry) => entry === 'failquery').length === 1) {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'searchFailed' }) });
      return;
    }
    if (query === 'samequery') await new Promise((resolve) => setTimeout(resolve, 450));
    if (query === 'baddecode') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ hits: [{ bad: true }] }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ hits: [hitFor(query)] }) });
  });
  await page.goto('/library');
  const input = page.getByTestId('ps-input');
  await searchFor(page, 'failquery');
  const empty = page.getByTestId('ps-empty');
  await expect(empty).toHaveAttribute('data-state', 'error', { timeout: 10_000 });
  await expect(page.getByTestId('ps-empty-title')).toHaveText('暂时无法搜索');
  await expect(page.getByTestId('ps-empty-body')).toHaveText('已保留关键词，请稍后重试。');
  await expect(input).toHaveValue('failquery');
  await expect(page.getByTestId('ps-row')).toHaveCount(0);
  await page.getByTestId('ps-recovery').click();
  await expect(page.locator('[data-testid="ps-row"][data-card="card-failquery"]')).toBeVisible({ timeout: 10_000 });
  expect(calls).toBe(2);

  await searchFor(page, 'baddecode');
  await expect(empty).toHaveAttribute('data-state', 'error', { timeout: 10_000 });
  await searchFor(page, 'newquery');
  await expect(page.getByTestId('ps-empty')).toHaveCount(0);
  await expect(page.locator('[data-testid="ps-row"][data-card="card-newquery"]')).toBeVisible({ timeout: 10_000 });

  const beforeSame = seen.filter((entry) => entry === 'samequery').length;
  await searchFor(page, 'samequery');
  await page.waitForTimeout(300);
  await input.press('Enter');
  await input.press('Enter');
  await expect(page.locator('[data-testid="ps-row"][data-card="card-samequery"]')).toBeVisible({ timeout: 10_000 });
  expect(seen.filter((entry) => entry === 'samequery').length - beforeSame).toBe(1);
  await expect(page.getByTestId('ps-submit')).toHaveAttribute('aria-busy', 'false');
});

test('B-07 browser Back and stale destinations restore or refresh the search safely', async ({ page }) => {
  const QUERY = 'zqxreturn';
  seedSearch(
    [
      { id: 'ret-s1', title: 'Return Source One', kind: 'web' },
      { id: 'ret-s2', title: 'Return Source Two', kind: 'web' },
    ],
    [
      { id: 'ret-c1', sourceId: 'ret-s1', idx: 1, title: `${QUERY} one`, answer: `${QUERY} answer one`, createdAt: '2026-12-11T09:00:02.000Z' },
      { id: 'ret-c2', sourceId: 'ret-s2', idx: 1, title: `${QUERY} two`, answer: `${QUERY} answer two`, createdAt: '2026-12-11T09:00:01.000Z' },
    ],
  );
  await page.goto('/library');
  await searchFor(page, QUERY);
  await expect(page.getByTestId('ps-row')).toHaveCount(2, { timeout: 10_000 });
  const filterLabel = 'Return Source One';
  await page.getByTestId('ps-filter-option').filter({ hasText: filterLabel }).click();
  await expect(page.getByTestId('ps-row')).toHaveCount(1);
  await page.locator('[data-testid="ps-row"][data-card="ret-c1"]').click();
  await expect(page.getByTestId('ps-target-badge')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL('/library');
  await expect(page.getByTestId('ps-input')).toHaveValue(QUERY);
  await expect(page.getByTestId('ps-scope')).toContainText(filterLabel);
  await expect(page.locator('[data-testid="ps-row"][data-card="ret-c1"]')).toBeFocused();

  // Stale target: removing the card while the tab context exists replaces the lesson with refreshed results.
  await page.locator('[data-testid="ps-row"][data-card="ret-c1"]').click();
  await expect(page.getByTestId('ps-target-badge')).toBeVisible();
  withE2EDb((db) => {
    db.$client.prepare("UPDATE cards SET deleted_at = ? WHERE id = 'ret-c1'").run(new Date().toISOString());
  });
  await page.reload();
  await expect(page).toHaveURL('/library', { timeout: 10_000 });
  await expect(page.getByTestId('ps-input')).toHaveValue(QUERY);
  await expect(page.getByTestId('ps-row')).toHaveCount(1);
  await expect(page.getByTestId('ps-row')).toHaveAttribute('data-card', 'ret-c2');
  await expect(page.getByTestId('ps-scope')).toHaveCount(0);
  await expect(page.getByTestId('ps-input')).toBeFocused();

  // Stale filter: when the only filtered source disappears, results fall back to all sources.
  seedSearch([{ id: 'ret-s3', title: 'Return Source Three' }], [
    { id: 'ret-c3', sourceId: 'ret-s3', idx: 1, title: `${QUERY} three`, answer: `${QUERY} answer three`, createdAt: '2026-12-12T09:00:00.000Z' },
  ]);
  await page.reload();
  await searchFor(page, QUERY);
  await expect(page.getByTestId('ps-row')).toHaveCount(2, { timeout: 10_000 });
  await page.getByTestId('ps-filter-option').filter({ hasText: 'Return Source Three' }).click();
  await expect(page.getByTestId('ps-row')).toHaveCount(1);
  await page.locator('[data-testid="ps-row"][data-card="ret-c3"]').click();
  await expect(page.getByTestId('ps-target-badge')).toBeVisible();
  withE2EDb((db) => {
    db.$client.prepare("UPDATE cards SET deleted_at = ? WHERE id = 'ret-c3'").run(new Date().toISOString());
  });
  await page.getByTestId('ps-back').click();
  await expect(page).toHaveURL('/library');
  await expect(page.getByTestId('ps-input')).toHaveValue(QUERY);
  await expect(page.getByTestId('ps-row')).toHaveCount(1);
  await expect(page.getByTestId('ps-row')).toHaveAttribute('data-card', 'ret-c2');
  await expect(page.getByTestId('ps-scope')).toHaveCount(0);
  await expect(page.getByTestId('ps-input')).toBeFocused();
});

test('B-07 a vanished source falls back to refreshed Library search without an invalid lesson entry', async ({ page }) => {
  const QUERY = 'zqxgone';
  seedSearch([{ id: 'gone-s', title: 'Gone source' }], [
    { id: 'gone-c', sourceId: 'gone-s', title: `${QUERY} card`, answer: `${QUERY} answer` },
  ]);
  await page.goto('/library');
  await searchFor(page, QUERY);
  await expect(page.getByTestId('ps-row')).toHaveCount(1, { timeout: 10_000 });
  await page.getByTestId('ps-row').click();
  await expect(page.getByTestId('ps-target-badge')).toBeVisible();
  withE2EDb((db) => {
    db.$client.prepare("DELETE FROM sources WHERE id = 'gone-s'").run();
  });
  await page.reload();
  await expect(page).toHaveURL('/library', { timeout: 10_000 });
  await expect(page.getByTestId('ps-input')).toHaveValue(QUERY);
  await expect(page.getByTestId('ps-input')).toBeFocused();
  await expect(page.getByTestId('ps-empty')).toHaveAttribute('data-state', 'empty');
  await expect(page.getByTestId('ps-target-badge')).toHaveCount(0);
});

test('B-07 browser Back restores the saved list scroll position before focusing the row', async ({ page }) => {
  const QUERY = 'zqxscroll';
  const cards = Array.from({ length: 16 }, (_, index) => ({
    id: `scroll-c${index}`,
    sourceId: 'scroll-s',
    idx: index + 1,
    title: `${QUERY} question ${index}`,
    answer: `${QUERY} answer ${index}`,
    createdAt: new Date(Date.UTC(2026, 11, 11, 9, 0, 0) - index * 60_000).toISOString(),
  }));
  seedSearch([{ id: 'scroll-s', title: 'Scroll source' }], cards);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/library');
  await searchFor(page, QUERY);
  const rows = page.getByTestId('ps-row');
  await expect(rows).toHaveCount(16, { timeout: 10_000 });
  await page.evaluate(() => window.scrollTo(0, 560));
  await rows.nth(7).click();
  await expect(page).toHaveURL(/\/lesson\//);
  await expect(page.getByTestId('ps-target-badge')).toBeVisible();
  const token = new URL(page.url()).searchParams.get('token')!;
  const stored = await page.evaluate((value) => {
    const raw = window.sessionStorage.getItem(`shixi.search.context.${value}`);
    return raw ? (JSON.parse(raw) as { scrollY: number }).scrollY : -1;
  }, token);
  expect(stored).toBeGreaterThan(200);
  await page.goBack();
  await expect(page).toHaveURL('/library');
  await expect(page.getByTestId('ps-row')).toHaveCount(16);
  await expect(page.locator('[data-testid="ps-row"][data-card="scroll-c7"]')).toBeFocused();
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThanOrEqual(Math.round(stored) - 2);
});

test('B-09 literal punctuation and special characters highlight the original substrings', async ({ page }) => {
  const QUERY = 'C++';
  seedSearch([{ id: 'lit-s', title: 'Literal source' }], [
    { id: 'lit-c1', sourceId: 'lit-s', title: `Learn ${QUERY} templates`, answer: `Use ${QUERY} in headers`, createdAt: '2026-12-11T09:00:02.000Z' },
    { id: 'lit-c2', sourceId: 'lit-s', title: 'Cache-Control 100% "quoted"', answer: 'Percent % literal and foo_bar', createdAt: '2026-12-11T09:00:01.000Z' },
  ]);
  await page.goto('/library');
  await searchFor(page, QUERY);
  const rows = page.getByTestId('ps-row');
  await expect(rows).toHaveCount(1, { timeout: 10_000 });
  expect(await rows.first().getByTestId('ps-highlight').allTextContents()).toEqual([QUERY, QUERY]);
  await searchFor(page, '100% "quoted"');
  await expect(rows).toHaveCount(1, { timeout: 10_000 });
  await expect(rows.first()).toHaveAttribute('data-card', 'lit-c2');
  await expect(rows.first().getByTestId('ps-row-title')).toContainText('100% "quoted"');
  await searchFor(page, '%');
  await expect(rows).toHaveCount(1, { timeout: 10_000 });
  await searchFor(page, 'foo_bar');
  await expect(rows).toHaveCount(1, { timeout: 10_000 });
  await searchFor(page, "' OR 1=1 --");
  await expect(page.getByTestId('ps-empty')).toHaveAttribute('data-state', 'empty', { timeout: 10_000 });
});

test('B-10 accessible names, reduced motion spinner and existing Library/Lesson controls remain', async ({ page }) => {
  seedSearch([{ id: 'acc-s', title: 'Accessible source' }], [
    { id: 'acc-c', sourceId: 'acc-s', title: 'zqxacc question', answer: 'zqxacc answer' },
  ]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/search', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ hits: [jsonHit({ cardId: 'acc-card', title: 'zqxacc result' })] }) });
  });
  await page.goto('/library');
  await expect(page.getByRole('search', { name: '资料库搜索' })).toBeVisible();
  const input = page.getByRole('textbox', { name: '搜索卡片或来源' });
  await expect(input).toHaveAttribute('placeholder', '搜索题目、答案或来源');
  await searchFor(page, 'zqxacc');
  await expect(page.getByRole('button', { name: '搜索中' })).toBeVisible();
  const animation = await page.getByTestId('ps-loading').evaluate((el) => getComputedStyle(el).animationName);
  expect(animation).toBe('none');
  await expect(page.getByTestId('ps-live')).toHaveText('搜索中');
  await expect(page.getByTestId('ps-row')).toHaveCount(1, { timeout: 10_000 });
  await expect(page.getByRole('button', { name: /清空搜索/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '搜索', exact: true })).toBeVisible();
  await expect(page.getByTestId('ps-filter-select')).toHaveAttribute('aria-label', '按来源筛选');
  await page.getByTestId('ps-clear').click();
  await expect(page.locator('[data-testid="lb-group"]').first()).toBeVisible();
  await expect(page.getByTestId('ps-input')).toBeFocused();
  await expect(page.getByTestId('lb-import')).toHaveAttribute('href', '/import');
  await expect(page.locator('[data-testid="mg-source-row"] [data-testid="mg-source-manage"]').first()).toBeVisible();
});
