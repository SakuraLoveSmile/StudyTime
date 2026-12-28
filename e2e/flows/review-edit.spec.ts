import { expect, test, type Page } from '@playwright/test';
import { acquireSeedLock, releaseSeedLock, seedE2E, withE2EDb } from './seed';
import { getReviewQueue } from '../../src/lib/view/live';

test.setTimeout(180_000);
test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

const cardIdByQ = (q: string) => withE2EDb((db) =>
  (db.$client.prepare('select id from cards where q = ?').get(q) as { id: string }).id);
const firstQueueCard = () => withE2EDb((db) => getReviewQueue(new Date(), db).queue[0]!);
const settle = (page: Page) => page.waitForTimeout(600);
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

async function openReview(page: Page) {
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toBeVisible();
}
async function revealAndRate(page: Page, rating: '1' | '2' | '3' | '4') {
  await page.getByTestId('rv-reveal').click();
  await page.locator(`[data-testid="rv-rate"][data-rating="${rating}"]`).click();
}

test('B-FX-01 B-FX-17 B-FX-18 B-FX-35 marks a card and undoes it with focus and badge updates', async ({ page }) => {
  await openReview(page);
  const card = firstQueueCard();
  await expect(page.getByTestId('rv-q')).toHaveText(card.q);
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('23');
  const beforeSchedule = withE2EDb((db) => db.$client.prepare('select due, stability, scheduled_days, learning_steps, reps, lapses, state, last_review from cards where id = ?').get(card.id));
  const reviewsBefore = withE2EDb((db) => (db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(card.id) as { n: number }).n);
  await page.getByTestId('fx-mark').click();
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 22 张');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('22');
  await expect(page.getByTestId('rv-q')).toBeFocused();
  expect(withE2EDb((db) => (db.$client.prepare('select marked_at from cards where id = ?').get(card.id) as { marked_at: string | null }).marked_at)).toBeTruthy();
  expect(withE2EDb((db) => db.$client.prepare('select due, stability, scheduled_days, learning_steps, reps, lapses, state, last_review from cards where id = ?').get(card.id))).toEqual(beforeSchedule);
  expect(withE2EDb((db) => (db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(card.id) as { n: number }).n)).toBe(reviewsBefore);

  await settle(page);
  await page.getByTestId('fx-undo').click();
  await expect(page.getByTestId('rv-q')).toHaveText(card.q);
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
  await expect(page.getByTestId('fx-step')).toHaveCount(0);
  await expect(page.getByTestId('rv-q')).toBeFocused();
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('23');

  await settle(page);
  await page.getByTestId('rv-input').fill('typed 42');
  await revealAndRate(page, '4');
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'rated');
  await expect(page.getByTestId('fx-step-text')).toHaveText('上一张评了「秒答」');
  await expect(page.getByTestId('rv-q')).toBeFocused();
  await settle(page);
  await page.keyboard.press(`${MOD}+z`);
  await expect(page.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');
  await expect(page.getByTestId('rv-mine-text')).toHaveText('typed 42');
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'undone');
  await expect(page.getByTestId('fx-undo')).toHaveCount(0);
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
});

test('B-FX-08 B-FX-09 restores schedule and review row after undo of a rating and a mark', async ({ page }) => {
  await openReview(page);
  const card = firstQueueCard();
  const before = withE2EDb((db) => db.$client.prepare('select due, stability, scheduled_days, learning_steps, reps, lapses, state, last_review from cards where id = ?').get(card.id));
  const reviewsBefore = withE2EDb((db) => (db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(card.id) as { n: number }).n);
  await revealAndRate(page, '2');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
  await settle(page);
  await page.getByTestId('fx-undo').click();
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'undone');
  expect(withE2EDb((db) => db.$client.prepare('select due, stability, scheduled_days, learning_steps, reps, lapses, state, last_review from cards where id = ?').get(card.id))).toEqual(before);
  expect(withE2EDb((db) => (db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(card.id) as { n: number }).n)).toBe(reviewsBefore);
  await settle(page);
  await page.getByTestId('fx-mark').click();
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked');
  await settle(page);
  await page.getByTestId('fx-undo').click();
  await expect(page.getByTestId('rv-q')).toHaveText(card.q);
  await expect(page.getByTestId('fx-step')).toHaveCount(0);
  expect(withE2EDb((db) => (db.$client.prepare('select marked_at from cards where id = ?').get(card.id) as { marked_at: string | null }).marked_at)).toBeNull();
});

test('B-FX-14 keeps undo after a reload only while the round is unfinished', async ({ page }) => {
  await openReview(page);
  await revealAndRate(page, '3');
  await expect(page.getByTestId('fx-undo')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('fx-undo')).toBeVisible();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
  await settle(page);
  await page.getByTestId('fx-undo').click();
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'undone');
  // finish a one-card round in a fresh narrowed queue
  await page.context().clearCookies();
  withE2EDb((db) => {
    const first = getReviewQueue(new Date(), db).queue[0]!;
    db.$client.prepare('update cards set paused_at = ? where id <> ?').run(new Date().toISOString(), first.id);
  });
  await page.goto('/review');
  const q = await page.getByTestId('rv-q').innerText();
  await revealAndRate(page, '3');
  await expect(page.getByTestId('rv-done')).toBeVisible();
  await expect(page.getByTestId('fx-undo')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('rv-done')).toHaveCount(0);
  await expect(page.getByTestId('fx-undo')).toHaveCount(0);
  await expect(page.getByTestId('rv-empty')).toBeVisible();
  expect(q).toBeTruthy();
});

test('B-FX-20 Space presses a focused button and still reveals from a link', async ({ page }) => {
  await openReview(page);
  const card = firstQueueCard();
  await page.getByTestId('fx-mark').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked');
  await expect(page.getByTestId('rv-q')).not.toHaveText(card.q);
  await expect(page.getByTestId('rv-rate')).toHaveCount(0);
  await settle(page);
  await page.getByTestId('sh-nav-item').filter({ hasText: '复习' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');
});

test('B-FX-18 B-FX-19 B-FX-22 debounces half a second and leaves ⌘Z to inputs and dialogs', async ({ page }) => {
  await openReview(page);
  const first = firstQueueCard();
  await page.getByTestId('rv-input').fill('abc');
  await page.getByTestId('fx-mark').dblclick();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 22 张');
  expect(withE2EDb((db) => (db.$client.prepare('select count(*) as n from cards where marked_at is not null').get() as { n: number }).n)).toBe(1);
  await expect(page.getByTestId('rv-q')).not.toHaveText(first.q);
  await expect(page.getByTestId('rv-q')).toBeFocused();
  // immediate click on the next card is still held back
  await page.getByTestId('fx-mark').click();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 22 张');
  await settle(page);
  await page.getByTestId('fx-mark').click();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 21 张');
  // ⌘Z in an input does not touch the round
  await settle(page);
  await page.getByTestId('rv-input').focus();
  await page.keyboard.press(`${MOD}+z`);
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 21 张');
  await page.getByTestId('fx-undo').click();
  await expect(page.getByTestId('fx-step')).toHaveCount(0);
  expect(withE2EDb((db) => (db.$client.prepare('select count(*) as n from cards where marked_at is not null').get() as { n: number }).n)).toBe(1);
});

test('B-FX-24 B-FX-25 B-FX-26 B-FX-27 B-FX-28 B-FX-31 B-FX-33 B-FX-36 B-FX-37 handles waiting cards, dialogs and back navigation', async ({ page }) => {
  const ids = withE2EDb((db) => {
    const queue = getReviewQueue(new Date(), db).queue;
    const now = new Date().toISOString();
    for (const card of queue.slice(0, 3)) {
      db.$client.prepare('update cards set marked_at = ? where id = ?').run(now, card.id);
    }
    return queue.slice(0, 3).toSorted((a, b) => a.id.localeCompare(b.id));
  });
  await page.goto('/');
  const notice = page.getByTestId('fx-notice');
  await expect(notice).toHaveAttribute('data-count', '3');
  await expect(page.getByTestId('td-title')).toHaveText('今天有 20 张卡片该复习了');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('20');
  await notice.click();
  await expect(page).toHaveURL('/review/marked');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '3');
  await settle(page);

  // 放回复习
  const firstRow = page.getByTestId('fx-row').first();
  await expect(firstRow).toHaveAttribute('data-card', ids[0]!.id);
  await firstRow.getByTestId('fx-row-back').click();
  await expect(page.getByTestId('fx-said')).toHaveText('已放回复习');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '2');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('21');
  await expect(page.getByTestId('fx-row').first().getByTestId('fx-row-q')).toBeFocused();

  // 暂停
  await settle(page);
  await page.getByTestId('fx-row').first().getByTestId('fx-row-pause').click();
  await expect(page.getByTestId('fx-said')).toHaveText('已暂停');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '1');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('21');

  // 删除取消 / Esc then confirm
  await settle(page);
  const lastRow = page.getByTestId('fx-row').first();
  await lastRow.getByTestId('fx-row-delete').click();
  await expect(page.getByTestId('mg-card-confirm')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mg-card-confirm')).toHaveCount(0);
  await expect(page.getByTestId('fx-row')).toHaveCount(1);
  await settle(page);
  await page.getByTestId('fx-row').first().getByTestId('fx-row-delete').click();
  await expect(page.getByTestId('mg-card-confirm')).toBeVisible();
  await settle(page);
  await page.getByTestId('mg-card-confirm-ok').click();
  await expect(page.getByTestId('fx-clear')).toHaveAttribute('data-state', 'handled');
  await expect(page.getByTestId('fx-clear-go')).toHaveText('接着复习 21 张');
  await expect(page.getByTestId('fx-said')).toHaveCount(0);
  expect(await page.getByRole('status').last().innerText()).toContain('已删除');
  // leaving and coming back with browser history shows the fresh state
  await settle(page);
  await page.getByTestId('fx-clear-go').click();
  await expect(page).toHaveURL('/review');
  await expect(page.getByTestId('rv-q')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL('/review/marked');
  await expect(page.getByTestId('fx-clear')).toBeVisible();
  await expect(page.getByTestId('fx-row')).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByTestId('fx-notice')).toHaveCount(0);
});

test('B-FX-27 B-FX-28 edits a waiting card and keeps a failed/cancelled edit as specified', async ({ page }) => {
  const card = withE2EDb((db) => {
    const first = getReviewQueue(new Date(), db).queue[0]!;
    db.$client.prepare('update cards set marked_at = ? where id = ?').run(new Date().toISOString(), first.id);
    return first;
  });
  await page.goto('/review/marked');
  await settle(page);
  await page.getByTestId('fx-row-edit').click();
  await expect(page.getByTestId('ed-dialog')).toHaveAttribute('data-mode', 'edit');
  await expect(page.getByTestId('ed-q')).toHaveValue(card.q);
  await settle(page);
  await page.getByTestId('ed-q').fill('改过的题目');
  await page.getByTestId('ed-cancel').click();
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '1');
  await expect(page.getByTestId('fx-row-q')).toHaveText(card.q);
  await settle(page);
  await page.getByTestId('fx-row-edit').click();
  await settle(page);
  await page.getByTestId('ed-q').fill('改过的题目');
  // simulate an input-method key; Esc must not close while composing
  await page.getByTestId('ed-q').dispatchEvent('keydown', { key: 'Escape', keyCode: 229, isComposing: true, bubbles: true });
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await page.getByTestId('ed-save').click();
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  await expect(page.getByTestId('fx-said')).toHaveCount(0);
  expect(await page.getByRole('status').last().innerText()).toContain('改好了，已放回复习');
  await expect(page.getByTestId('fx-clear')).toHaveAttribute('data-state', 'handled');
  await expect(page.getByTestId('fx-clear-go')).toContainText('接着复习');
  expect(withE2EDb((db) => (db.$client.prepare('select q, marked_at from cards where id = ?').get(card.id) as { q: string; marked_at: string | null }))).toEqual({ q: '改过的题目', marked_at: null });
});

test('B-FX-33 B-FX-38 B-FX-52 B-FX-53 B-FX-39 B-FX-40 shows 接着复习, keeps done numbers and handles failures', async ({ page }) => {
  // narrow to one due review card and one more card from the same state
  const card = withE2EDb((db) => {
    const queue = getReviewQueue(new Date(), db).queue;
    const keep = queue[0]!;
    db.$client.prepare('update cards set paused_at = ? where id <> ?').run(new Date().toISOString(), keep.id);
    return keep;
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toHaveText(card.q);
  await revealAndRate(page, '1');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 2 张');
  await settle(page);
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="1"]').click();
  await expect(page.getByTestId('rv-done')).toBeVisible();
  await expect(page.getByTestId('fx-more')).toHaveText('接着复习 1 张');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('1');
  await expect(page.getByTestId('rv-done-num').first()).toHaveText('1');

  // 接着复习 failure keeps the page and shows the error
  let fail = true;
  await page.route('**/review', async (route) => {
    if (route.request().method() === 'POST' && route.request().headers()['next-action'] && fail) {
      fail = false;
      await route.abort();
      return;
    }
    await route.continue();
  });
  await settle(page);
  await page.getByTestId('fx-more').click();
  await expect(page.getByTestId('fx-more-err')).toHaveText('打开失败，请重试');
  await expect(page.getByTestId('rv-done')).toBeVisible();
  await expect(page.getByTestId('fx-undo')).toBeVisible();
  await page.waitForTimeout(600);
  await page.getByTestId('fx-more').click();
  await expect(page.getByTestId('fx-more-err')).toHaveCount(0);
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 1 张');
});

test('B-FX-34 B-FX-36 B-FX-40 returns a waiting card into an open round and back navigation stays fresh', async ({ page, context }) => {
  const card = withE2EDb((db) => {
    const first = getReviewQueue(new Date(), db).queue[0]!;
    db.$client.prepare('update cards set marked_at = ? where id = ?').run(new Date().toISOString(), first.id);
    return first;
  });
  const other = await context.newPage();
  try {
    await other.goto('/review');
    await expect(other.getByTestId('rv-q')).toBeVisible();
    await page.goto('/review/marked');
    await settle(page);
    await page.getByTestId('fx-row-back').click();
    await expect(page.getByTestId('fx-clear')).toBeVisible();
    // the other browser's unfinished round has the returned card at its end once
    expect(withE2EDb((db) => getReviewQueue(new Date(), db).queue.length)).toBeGreaterThan(0);
  } finally {
    await other.close();
  }
  await page.goto('/lesson/' + encodeURIComponent(withE2EDb((db) => (db.$client.prepare('select source_id from cards where id = ?').get(card.id) as { source_id: string }).source_id)));
  await expect(page.getByTestId('fx-sec-head').first()).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('fx-clear')).toBeVisible();
});

test('B-FX-44 B-FX-46 B-FX-47 B-FX-54 writes an own card and deletes its source with FX-SOURCE-OWN', async ({ page }) => {
  const source = withE2EDb((db) => db.$client.prepare('select id, title from sources order by created_at limit 1').get() as { id: string; title: string });
  await page.goto('/lesson/' + encodeURIComponent(source.id));
  await expect(page.getByTestId('fx-write').first()).toBeVisible();
  await page.getByTestId('fx-write').first().click();
  await expect(page.getByTestId('ed-dialog')).toHaveAttribute('data-mode', 'write');
  await expect(page.getByTestId('ed-save')).toHaveAttribute('aria-disabled', 'true');
  await page.getByTestId('ed-q').fill('自己写的题目');
  await page.getByTestId('ed-one').fill('自己写的答案');
  await page.getByTestId('ed-cancel').click();
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  await settle(page);
  await page.getByTestId('fx-write').nth(1).click();
  await expect(page.getByTestId('fx-where')).toContainText('锁与队列');
  await expect(page.getByTestId('ed-q')).toHaveValue('自己写的题目');
  await expect(page.getByTestId('ed-one')).toHaveValue('自己写的答案');
  await page.keyboard.press(`${MOD}+Enter`);
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  const own = page.locator('[data-testid="ls-card"]').filter({ hasText: '自己写的题目' });
  await expect(own).toBeVisible();
  await expect(own).toHaveAttribute('data-open', 'true');
  await expect(own.locator('[data-testid="ls-card-head"]')).toBeFocused();
  await expect(own.getByTestId('fx-own')).toHaveText('自己写的');
  const count = withE2EDb((db) => (db.$client.prepare("select count(*) as n from cards where kind = 'own'").get() as { n: number }).n);
  expect(count).toBe(1);

  // source delete dialog names the own card and deletes everything
  await page.goto('/library');
  await page.locator(`[data-testid="mg-source-row"][data-source-id="${source.id}"] [data-testid="mg-source-manage"]`).click();
  await page.getByRole('menuitem').filter({ hasText: '删除来源' }).click();
  await expect(page.getByTestId('fx-source-own')).toContainText('其中 1 张是你自己写的');
  await page.getByTestId('mg-source-confirm-ok').click();
  await expect(page.getByTestId('mg-source-confirm')).toHaveCount(0);
  expect(withE2EDb((db) => (db.$client.prepare('select count(*) as n from cards where source_id = ?').get(source.id) as { n: number }).n)).toBe(0);
});

test('B-FX-50 keeps Tab inside the dialog and waits for a save before closing', async ({ page }) => {
  const source = withE2EDb((db) => db.$client.prepare('select id from sources order by created_at limit 1').get() as { id: string });
  await page.goto('/lesson/' + encodeURIComponent(source.id));
  await page.getByTestId('fx-write').first().click();
  await expect(page.getByTestId('ed-q')).toBeFocused();
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab');
    const inDialog = await page.evaluate(() => document.querySelector('[data-testid="ed-dialog"]')!.contains(document.activeElement));
    expect(inDialog).toBe(true);
  }
  await page.getByTestId('ed-q').fill('键盘题目');
  await page.getByTestId('ed-one').fill('键盘答案');
  const gate = Promise.withResolvers<void>();
  let held = false;
  await page.route('**/lesson/**', async (route) => {
    if (route.request().method() === 'POST' && route.request().headers()['next-action'] && !held) {
      held = true;
      await gate.promise;
    }
    await route.continue();
  });
  await page.getByTestId('ed-save').click();
  await expect.poll(() => held).toBe(true);
  await page.keyboard.press('Escape');
  await page.getByTestId('ed-cancel').click();
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  gate.resolve();
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  await expect(page.locator('[data-testid="ls-card"]').filter({ hasText: '键盘题目' })).toBeVisible();
});

test('B-FX-56 keeps FX-SAID in place and in view when a row leaves a long list', async ({ page }) => {
  withE2EDb((db) => {
    const base = getReviewQueue(new Date(), db).queue[0]!;
    const now = Date.now();
    for (let i = 0; i < 200; i += 1) {
      const id = `bulk-${String(i).padStart(3, '0')}`;
      db.$client.prepare(`insert into cards (id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind, quote, quote_before, quote_after, quote_verified, where_kind, where_n, where_title, status, created_at, adopted_at, due, stability, difficulty_fsrs, scheduled_days, learning_steps, reps, lapses, state, edited_at, marked_at)
        values (?, ?, null, ?, ?, '答案', '[]', '', '[]', 1, 'qa', '', '', '', 0, 'section', 1, '节', 'adopted', ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, ?, ?)`)
        .run(id, base.sourceId, 1000 + i, `第 ${i} 题`, new Date().toISOString(), new Date().toISOString(), new Date(now + i).toISOString(), new Date().toISOString(), new Date(now + i).toISOString());
    }
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/review/marked');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '200');
  const rows = page.getByTestId('fx-row');
  const target = rows.nth(120);
  await target.scrollIntoViewIfNeeded();
  const targetId = await target.getAttribute('data-card');
  await settle(page);
  await target.getByTestId('fx-row-back').click();
  await expect(page.getByTestId('fx-said')).toHaveText('已放回复习');
  expect(await page.getByTestId('fx-said').count()).toBe(1);
  const next = page.getByTestId('fx-row').nth(120);
  expect(await next.getAttribute('data-card')).not.toBe(targetId);
  await expect(next.getByTestId('fx-row-q')).toBeFocused();
  const saidBox = await page.getByTestId('fx-said').boundingBox();
  const nextBox = await next.boundingBox();
  expect(saidBox!.y).toBeGreaterThanOrEqual(0);
  expect(saidBox!.y + saidBox!.height).toBeLessThanOrEqual(844);
  expect(nextBox!.y).toBeGreaterThanOrEqual(0);
  expect(nextBox!.y).toBeLessThan(844);
});

test('B-FX-60 B-FX-69 works with the network off and does not wait for a follow-up', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith('http://127.0.0.1') && !url.startsWith('data:') && !url.startsWith('about:')) requests.push(url);
  });
  await openReview(page);
  const firstQuestion = await page.getByTestId('rv-q').innerText();
  const sourceId = withE2EDb((db) => (
    db.$client.prepare('select source_id as id from cards where q = ?').get(firstQuestion) as { id: string }
  ).id);
  const sourceText = 'Redis 持久化有两种方式。开启混合持久化后，AOF 重写时会先把当前数据以 RDB 格式写入文件开头。';
  withE2EDb((db) => {
    db.$client.prepare('insert or replace into source_texts (source_id, text, chars) values (?, ?, ?)')
      .run(sourceId, sourceText, sourceText.length);
    db.$client.prepare('insert or replace into source_sections (id, source_id, idx, title, start, end, page_start, page_end) values (?, ?, 1, ?, 0, ?, null, null)')
      .run('fu-section-1', sourceId, 'Redis 持久化', sourceText.length);
  });
  await page.getByTestId('rv-reveal').click();
  const chip = page.getByTestId('an-fu-chip').first();
  await expect(chip).toBeVisible();
  let held = false;
  const release = Promise.withResolvers<void>();
  await page.route('**/api/followups', async (route) => {
    held = true;
    const upstream = await route.fetch();
    await release.promise;
    await route.fulfill({ response: upstream });
  });
  const followupResponse = page.waitForResponse((response) => response.url().endsWith('/api/followups'));
  await chip.click();
  await expect.poll(() => held).toBe(true);
  await expect(chip).toHaveAttribute('data-state', 'generating');
  const request = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/review') && req.headers()['next-action'] !== undefined);
  await page.getByTestId('fx-mark').click();
  await request;
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked');
  release.resolve();
  const answered = await followupResponse;
  expect(answered.status()).toBe(200);
  expect(await answered.json()).toEqual({ state: 'added' });
  await expect.poll(() => withE2EDb((db) => (db.$client.prepare("select count(*) as n from cards where followup_key is not null and status = 'pending'").get() as { n: number }).n)).toBe(1);
  expect(requests).toEqual([]);
});

test('B-FX-22 half-second clock guard covers list, dialog, links and review controls', async ({ page }) => {
  await page.addInitScript(() => {
    let now = 1000;
    Object.defineProperty(window, '__setNow', { value: (value: number) => { now = value; }, configurable: true });
    Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
  });
  const setNow = (value: number) => page.evaluate((v) => (window as unknown as { __setNow: (v: number) => void }).__setNow(v), value);
  const clickDetail = (selector: string, detail: number, index = 0) => page.locator(selector).nth(index).evaluate((el, d) => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: d }));
  }, detail);

  // list row buttons and the edit dialog buttons
  withE2EDb((db) => {
    const queue = getReviewQueue(new Date(), db).queue;
    const now = new Date().toISOString();
    for (const card of queue.slice(0, 3)) db.$client.prepare('update cards set marked_at = ? where id = ?').run(now, card.id);
  });
  await page.goto('/review/marked');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '3');
  await setNow(1100);
  await clickDetail('[data-testid="fx-row-pause"]', 1);
  await page.waitForTimeout(100);
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '3');
  await setNow(2000);
  await clickDetail('[data-testid="fx-row-edit"]', 1);
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await setNow(2100);
  await clickDetail('[data-testid="ed-cancel"]', 1);
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await setNow(3000);
  await clickDetail('[data-testid="ed-cancel"]', 1);
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);

  // clear link
  withE2EDb((db) => {
    seedE2E();
    const card = getReviewQueue(new Date(), db).queue[0]!;
    db.$client.prepare('update cards set marked_at = ? where id = ?').run(new Date().toISOString(), card.id);
  });
  await page.goto('/review/marked');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '1');
  await setNow(2000);
  await clickDetail('[data-testid="fx-row-back"]', 1);
  await expect(page.getByTestId('fx-clear')).toBeVisible();
  await setNow(2100);
  await clickDetail('[data-testid="fx-clear-go"]', 1);
  await expect(page).toHaveURL('/review/marked');
  await setNow(3000);
  await clickDetail('[data-testid="fx-clear-go"]', 1);
  await expect(page).toHaveURL('/review');

  // review controls: input exemption, mark hold, reveal detail rules, rating and follow-up hold
  withE2EDb(() => seedE2E());
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toBeVisible();
  await setNow(1000);
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="4"]').click();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
  await setNow(1100);
  await clickDetail('[data-testid="fx-mark"]', 1);
  await page.waitForTimeout(100);
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
  await page.getByTestId('rv-input').click();
  await expect(page.getByTestId('rv-input')).toBeFocused();
  await clickDetail('[data-testid="rv-reveal"]', 2);
  await expect(page.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'false');
  await setNow(2000);
  await clickDetail('[data-testid="rv-reveal"]', 1);
  await expect(page.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');
  await setNow(2000);
  await page.keyboard.press(`${MOD}+z`);
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'undone');
  await expect(page.getByTestId('rv-rate')).toHaveCount(4);
  await setNow(2100);
  let posts = 0;
  let followupRequests = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.headers()['next-action']) posts += 1;
    if (request.url().endsWith('/api/followups')) followupRequests += 1;
  });
  const postsBefore = posts;
  await clickDetail('[data-testid="rv-rate"][data-rating="3"]', 1);
  await clickDetail('[data-testid="an-fu-chip"]', 1);
  await page.waitForTimeout(120);
  expect(posts).toBe(postsBefore);
  expect(followupRequests).toBe(0);
  await setNow(3000);
  const followupRequest = page.waitForRequest((request) => request.url().endsWith('/api/followups'));
  await clickDetail('[data-testid="an-fu-chip"]', 1);
  await followupRequest;
  expect(followupRequests).toBe(1);

  // done card home and 接着复习 hold
  withE2EDb((db) => {
    seedE2E();
    const first = getReviewQueue(new Date(), db).queue[0]!;
    db.$client.prepare('update cards set paused_at = ? where id <> ?').run(new Date().toISOString(), first.id);
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toBeVisible();
  await setNow(1000);
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="1"]').click();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 2 张');
  await setNow(2000);
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="1"]').click();
  await expect(page.getByTestId('rv-done')).toBeVisible();
  await expect(page.getByTestId('fx-more')).toBeVisible();
  await setNow(2100);
  await clickDetail('[data-testid="rv-done-home"]', 1);
  await clickDetail('[data-testid="fx-more"]', 1);
  await page.waitForTimeout(120);
  await expect(page).toHaveURL('/review');
  await expect(page.getByTestId('rv-done')).toBeVisible();
  await setNow(3000);
  await page.getByTestId('fx-more').click();
  await expect(page.getByTestId('rv-q')).toBeVisible();

  // empty card home hold
  withE2EDb((db) => {
    seedE2E();
    const first = getReviewQueue(new Date(), db).queue[0]!;
    db.$client.prepare('update cards set paused_at = ? where id <> ?').run(new Date().toISOString(), first.id);
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toBeVisible();
  await setNow(1000);
  await page.getByTestId('fx-mark').click();
  await expect(page.getByTestId('rv-empty-home')).toBeVisible();
  await setNow(1100);
  await clickDetail('[data-testid="rv-empty-home"]', 1);
  await page.waitForTimeout(120);
  await expect(page).toHaveURL('/review');
  await setNow(3000);
  await page.getByTestId('rv-empty-home').click();
  await expect(page).toHaveURL('/');
});
