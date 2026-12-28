import { expect, test, type Page } from '@playwright/test';

const STATES = [
  'review-question', 'review-answer', 'review-rated', 'review-undone', 'review-marked',
  'review-refused', 'review-undo-failed', 'review-mark-failed', 'review-own',
  'done-marked', 'done-cleared', 'done-plain', 'done-more', 'done-more-failed',
  'done-empty', 'done-all-marked', 'done-next',
  'fix-list', 'fix-said', 'fix-delete', 'fix-edge', 'fix-cleared', 'fix-empty',
  'today-marked', 'today-clear', 'lesson-menu', 'lesson-marked', 'lesson-own',
  'edit-card', 'edit-missing', 'write-card', 'write-failed', 'write-gone', 'source-delete',
];
const SCALE125 = ['review-rated', 'review-mark-failed', 'done-marked', 'done-cleared', 'fix-edge',
  'today-marked', 'lesson-own', 'edit-missing', 'write-card', 'write-gone'];

async function frame(page: Page, state: string, width = 1280, height = 800) {
  await page.setViewportSize({ width, height });
  const response = await page.goto(`/dev/frames?state=fx-${state}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByTestId('sh-app')).toBeVisible();
}

test('S-FX-01 S-FX-02 S-FX-04 puts 这张有问题 in the last row of the card on both sides', async ({ page }) => {
  await frame(page, 'review-question');
  await expect(page.getByTestId('fx-foot')).toBeVisible();
  const questionOrder = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="rv-card"]')!;
    const foot = card.lastElementChild!;
    return [foot.getAttribute('data-testid'), ...[...foot.children].map((el) => el.getAttribute('data-testid'))];
  });
  expect(questionOrder).toEqual(['fx-foot', 'rv-reveal', 'fx-mark']);
  const revealBox = await page.getByTestId('rv-reveal').boundingBox();
  const markBox = await page.getByTestId('fx-mark').boundingBox();
  const cardBox = await page.getByTestId('rv-card').boundingBox();
  expect(revealBox!.x).toBeLessThan(markBox!.x);
  expect(markBox!.x + markBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);
  expect(markBox!.height).toBeLessThan(30);

  await frame(page, 'review-answer');
  const answerOrder = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="rv-card"]')!;
    const foot = card.lastElementChild!;
    return [foot.getAttribute('data-testid'), ...[...foot.children].map((el) => el.getAttribute('data-testid'))];
  });
  expect(answerOrder).toEqual(['fx-foot', 'rv-src', 'fx-mark']);
  const src = await page.getByTestId('rv-src').boundingBox();
  const mark = await page.getByTestId('fx-mark').boundingBox();
  expect(src!.x).toBeLessThan(mark!.x);
  expect(mark!.x + mark!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);

  await frame(page, 'review-rated');
  const step = await page.getByTestId('fx-step').boundingBox();
  const ratedCard = await page.getByTestId('rv-card').boundingBox();
  const keys = await page.getByTestId('rv-keys').boundingBox();
  expect(step!.y).toBeGreaterThan(ratedCard!.y + ratedCard!.height - 1);
  expect(keys!.y).toBeGreaterThan(step!.y);
});

test('S-FX-03 S-FX-05 S-FX-08 S-FX-09 renders step lines and done/empty layouts', async ({ page }) => {
  await frame(page, 'review-undo-failed');
  expect(await page.getByTestId('fx-step').getAttribute('data-state')).toBe('undo-failed');
  await expect(page.getByTestId('fx-undo-kbd')).toBeVisible();
  const step = await page.getByTestId('fx-step').boundingBox();
  const undo = await page.getByTestId('fx-undo').boundingBox();
  expect(undo!.y + undo!.height).toBeLessThanOrEqual(step!.y + step!.height + 1);

  await frame(page, 'done-marked');
  const done = await page.getByTestId('rv-done').boundingBox();
  const doneStep = await page.getByTestId('fx-step').boundingBox();
  const list = await page.getByTestId('fx-list').boundingBox();
  expect(doneStep!.y).toBeGreaterThan(done!.y + done!.height - 1);
  expect(list!.y).toBeGreaterThan(doneStep!.y);

  await frame(page, 'done-empty');
  await expect(page.getByTestId('rv-empty-body')).toBeVisible();
  await frame(page, 'done-next');
  await expect(page.getByTestId('fx-more')).toBeVisible();
  await expect(page.getByTestId('rv-empty-import')).toHaveCount(0);
  await frame(page, 'done-more-failed');
  const moreErr = await page.getByTestId('fx-more-err').boundingBox();
  const more = await page.getByTestId('fx-more').boundingBox();
  expect(moreErr!.x).toBeGreaterThanOrEqual(more!.x + more!.width - 1);
  expect(moreErr!.y).toBeGreaterThanOrEqual(more!.y);
});

test('S-FX-10 S-FX-11 S-FX-12 S-FX-13 S-FX-14 S-FX-15 lays out the waiting page and its rows', async ({ page }) => {
  await frame(page, 'fix-list');
  const list = await page.getByTestId('fx-list').boundingBox();
  expect(list!.width).toBe(660);
  expect(Math.abs(list!.x - (1280 - 184 - 660) / 2 - 184)).toBeLessThanOrEqual(2);
  const rows = await page.getByTestId('fx-row').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  expect(rows).toHaveLength(3);
  for (let i = 1; i < rows.length; i += 1) {
    expect(rows[i]!.top - (rows[i - 1]!.top + rows[i - 1]!.height)).toBeCloseTo(8, 0);
  }
  const firstRow = page.getByTestId('fx-row').first();
  const qId = await firstRow.getByTestId('fx-row-q').getAttribute('id');
  await expect(firstRow.getByTestId('fx-row-edit')).toHaveAttribute('aria-describedby', qId!);
  await frame(page, 'fix-said');
  const said = await page.getByTestId('fx-said').boundingBox();
  const row2 = await page.getByTestId('fx-row').nth(1).boundingBox();
  expect(said!.y + said!.height).toBeLessThanOrEqual(row2!.y + 1);
  await frame(page, 'fix-edge');
  const err = await page.getByTestId('fx-row-err');
  await expect(err).toHaveText('暂停失败，请重试');
  const color = await err.evaluate((el) => getComputedStyle(el).color);
  expect(color).not.toBe('rgb(21, 24, 38)');
});

test('S-FX-16 S-FX-17 S-FX-27 lays out clear blocks and dialogs on the waiting page', async ({ page }) => {
  await frame(page, 'fix-cleared');
  await expect(page.locator('h1')).toHaveCount(1);
  const clear = await page.getByTestId('fx-clear').boundingBox();
  expect(clear!.width).toBe(660);
  await frame(page, 'fix-empty');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.getByTestId('fx-clear-body')).toBeVisible();
  await frame(page, 'fix-delete');
  await expect(page.locator('h1')).toHaveCount(1);
  const dialog = await page.getByTestId('mg-modal').boundingBox();
  expect(dialog!.width).toBe(1280);
  expect(dialog!.height).toBe(800);
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mg-modal')).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden');
});

test('S-FX-18 S-FX-19 S-FX-20 S-FX-21 S-FX-22 S-FX-32 lays out today and lesson states', async ({ page }) => {
  await frame(page, 'today-marked');
  const notice = await page.getByTestId('fx-notice').boundingBox();
  const main = await page.getByTestId('sh-main').boundingBox();
  expect(notice!.width).toBeGreaterThan(500);
  expect(notice!.x).toBeGreaterThanOrEqual(main!.x);
  const go = await page.getByTestId('fx-notice-go').boundingBox();
  expect(go!.x + go!.width).toBeGreaterThan(notice!.x + notice!.width - 30);

  await frame(page, 'lesson-menu');
  const head = await page.getByTestId('fx-sec-head').first().boundingBox();
  const write = page.getByTestId('fx-write').first();
  const writeBox = await write.boundingBox();
  const title = await page.getByTestId('ls-sec-title').first().boundingBox();
  expect(title!.x).toBeLessThan(writeBox!.x);
  expect(Math.abs((writeBox!.y + writeBox!.height / 2) - (title!.y + title!.height / 2))).toBeLessThan(8);
  await expect(write).toHaveAttribute('aria-describedby', /sec-title-/);
  await expect(page.getByTestId('fx-menu-edit')).toBeVisible();
  const menu = await page.getByTestId('mg-card-menu').boundingBox();
  expect(menu!.width).toBeGreaterThanOrEqual(190);

  await frame(page, 'lesson-marked');
  const marked = page.locator('[data-testid="ls-card"][data-marked="true"]');
  await expect(marked).toHaveCount(1);
  await frame(page, 'lesson-own');
  const own = page.locator('[data-testid="fx-own"]');
  await expect(own).toBeVisible();
  const cards = page.locator('[data-testid="ls-card"]');
  await expect(cards.nth(9)).toHaveAttribute('data-open', 'true');
  await expect(cards.nth(9).getByTestId('an-tabs')).toHaveCount(0);

  await frame(page, 'source-delete');
  const body = page.getByTestId('mg-source-confirm-body');
  await expect(body.locator(':scope > *').nth(2)).toHaveAttribute('data-testid', 'fx-source-own');
});

test('S-FX-24 S-FX-25 S-FX-26 S-FX-28 lays out dialogs and narrow/scale states', async ({ page }) => {
  await frame(page, 'edit-card');
  await expect(page.getByTestId('ed-dialog')).toHaveAttribute('data-mode', 'edit');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden');
  await frame(page, 'write-failed');
  await expect(page.getByTestId('ed-save-state')).toBeVisible();
  await frame(page, 'write-gone', 390, 844);
  const stateBox = await page.getByTestId('ed-save-state').boundingBox();
  const buttons = await page.getByTestId('ed-btns').boundingBox();
  expect(stateBox!.y).toBeLessThan(buttons!.y);
  expect(buttons!.x + buttons!.width).toBeLessThanOrEqual(390 - 16);

  for (const state of STATES) {
    await frame(page, state, 390, 844);
    const metrics = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      kbd: (() => { const el = document.querySelector<HTMLElement>('[data-testid="fx-undo-kbd"]'); return el ? getComputedStyle(el).display : null; })(),
      mark: (() => { const el = document.querySelector<HTMLElement>('[data-testid="fx-mark"]'); if (!el) return null; const r = el.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(el); return { h: r.height, lines: range.getClientRects().length }; })(),
    }));
    expect(metrics.scrollW).toBeLessThanOrEqual(metrics.clientW);
    if (metrics.kbd) expect(metrics.kbd).toBe('none');
    if (metrics.mark) {
      expect(metrics.mark.h).toBeLessThan(30);
      expect(metrics.mark.lines).toBe(1);
    }
  }
  for (const state of SCALE125) {
    await frame(page, state, 390, 844);
    await page.addStyleTag({ content: ':root { --font-scale: 1.25; }' });
    await page.waitForTimeout(20);
    expect(await page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(await page.evaluate(() => document.documentElement.clientWidth));
    const kbd = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-testid="fx-undo-kbd"]');
      return el ? getComputedStyle(el).display : null;
    });
    if (kbd) expect(kbd).toBe('none');
  }
});

test('S-FX-05 focuses titles and row questions without an outline', async ({ page }) => {
  const checks: [string, string][] = [
    ['review-question', 'rv-q'], ['done-marked', 'rv-done-title'],
    ['done-empty', 'rv-empty-title'], ['fix-list', 'fx-row-q'], ['fix-empty', 'fx-clear-title'],
  ];
  for (const [state, id] of checks) {
    await frame(page, state);
    const target = page.getByTestId(id).first();
    await target.evaluate((el: HTMLElement) => el.focus());
    const style = await target.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { style: cs.outlineStyle, width: cs.outlineWidth };
    });
    expect(style.style === 'none' || style.width === '0px').toBe(true);
  }
});

test('S-FX-29 gives coarse pointers a larger hit area without moving boxes', async ({ browser }) => {
  const normalCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
  const touchCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'zh-CN' });
  const normal = await normalCtx.newPage();
  const mobile = await touchCtx.newPage();
  try {
    expect(await mobile.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    for (const [state, id] of [['review-question', 'fx-mark'], ['review-rated', 'fx-undo'], ['lesson-own', 'fx-write']] as const) {
      await frame(normal, state, 390, 844);
      await frame(mobile, state, 390, 844);
      const normalBox = await normal.getByTestId(id).first().boundingBox();
      await mobile.getByTestId(id).first().scrollIntoViewIfNeeded();
      const coarseBox = await mobile.getByTestId(id).first().boundingBox();
      expect(coarseBox!.x).toBeCloseTo(normalBox!.x, 0);
      expect(coarseBox!.y).toBeCloseTo(normalBox!.y, 0);
      expect(coarseBox!.width).toBeCloseTo(normalBox!.width, 0);
      expect(coarseBox!.height).toBeCloseTo(normalBox!.height, 0);
      for (const above of [true, false]) {
        const hit = await mobile.evaluate(({ id, above }) => {
          const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
          const r = el.getBoundingClientRect();
          const y = above ? r.top - 6 : r.bottom + 6;
          return document.elementFromPoint(r.left + r.width / 2, y)?.closest(`[data-testid="${id}"]`) !== null;
        }, { id, above });
        expect(hit).toBe(true);
      }
    }
    // tapping the expanded area of fx-write presses the button
    await frame(mobile, 'lesson-own', 390, 844);
    const write = mobile.getByTestId('fx-write').first();
    await write.scrollIntoViewIfNeeded();
    const box = (await write.boundingBox())!;
    await mobile.touchscreen.tap(box.x + box.width / 2, box.y - 6);
    await expect(mobile.getByTestId('ed-dialog')).toBeVisible();
    await mobile.keyboard.press('Escape');
    await expect(mobile.getByTestId('ed-dialog')).toHaveCount(0);
    // a tap on the first card below fx-write still opens that card
    const firstCard = mobile.locator('[data-testid="ls-card"]').first();
    await expect(firstCard).toHaveAttribute('data-open', 'false');
    const head = firstCard.locator('[data-testid="ls-card-head"]');
    await head.scrollIntoViewIfNeeded();
    const headBox = (await head.boundingBox())!;
    await mobile.touchscreen.tap(headBox.x + headBox.width / 2, headBox.y + headBox.height / 2);
    await expect(firstCard).toHaveAttribute('data-open', 'true');
  } finally {
    await normalCtx.close();
    await touchCtx.close();
  }
});

test('S-FX-30 adds no rich media inside fx hooks and no undocumented fx hook', async ({ page }) => {
  for (const state of STATES) {
    await frame(page, state);
    const bad = await page.evaluate(() => {
      const allowed = new Set([
        'fx-foot', 'fx-mark', 'fx-step', 'fx-step-text', 'fx-step-last', 'fx-undo', 'fx-undo-kbd',
        'fx-list', 'fx-title', 'fx-hint', 'fx-said', 'fx-row', 'fx-row-q', 'fx-row-a', 'fx-row-src',
        'fx-row-acts', 'fx-row-edit', 'fx-row-back', 'fx-row-pause', 'fx-row-delete', 'fx-row-err',
        'fx-more', 'fx-more-err', 'fx-clear', 'fx-clear-title', 'fx-clear-body', 'fx-clear-go', 'fx-clear-home',
        'fx-notice', 'fx-notice-text', 'fx-notice-hint', 'fx-notice-go', 'fx-sec-head', 'fx-write',
        'fx-card-marked', 'fx-own', 'fx-menu-edit', 'fx-menu-back', 'fx-where', 'fx-source-own',
      ]);
      const nodes = [...document.querySelectorAll<HTMLElement>('[data-testid^="fx-"]')];
      return {
        unknown: nodes.map((el) => el.dataset.testid!).filter((id) => !allowed.has(id)),
        media: nodes.filter((el) => el.querySelector('svg, img')).map((el) => el.dataset.testid!),
      };
    });
    expect(bad).toEqual({ unknown: [], media: [] });
  }
});

test('B-FX-63 B-FX-64 draws the 34 states without calling a server action and without sideways scroll', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && (request.url().includes('/review') || request.headers()['next-action'])) {
      posts.push(request.url());
    }
  });
  for (const state of STATES) {
    await frame(page, state);
    await expect(page.getByTestId('sh-app')).toHaveCount(1);
    const width = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(width.scroll).toBeLessThanOrEqual(width.client);
  }
  expect(posts).toEqual([]);
});
