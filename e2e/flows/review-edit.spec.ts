import { expect, test, type Page } from '@playwright/test';
import { acquireSeedLock, releaseSeedLock, seedE2E, withE2EDb } from './seed';
import { getReviewQueue } from '../../src/lib/view/live';
import { saveOwnCard, setCardMarked, setCardPaused, softDeleteCard } from '../../src/lib/db/repo';
import { localDayKey } from '../../src/lib/srs/stats';

test.setTimeout(180_000);
test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

const firstQueueCard = () => withE2EDb((db) => getReviewQueue(new Date(), db).queue[0]!);
const settle = (page: Page) => page.waitForTimeout(600);
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
// R1-01: 忘了 puts the card back in RELEARN_MINUTES (SPEC §5.16), and a finished round's
// 接着复习 counts the cards still due today (SPEC §5.2, §5.9). In the last minutes of a local
// day those requeued cards land tomorrow, so the button is correctly absent then. That
// number is read back from the database with the very function the server counted it with
// (SPEC §5.7) instead of predicted from the clock: a prediction flips a minute early at the
// boundary, and a round that itself crosses local midnight has no number to predict at all.
const dueToday = (): number => withE2EDb((db) => getReviewQueue(new Date(), db).due);
/** N of §5.9 as the server answered it, or null when the round ran across local midnight. */
const leftOfRound = (day: string): number | null => (localDayKey(new Date()) === day ? dueToday() : null);
const expectNoMoreToday = async (page: Page) => {
  await expect(page.getByTestId('fx-more')).toHaveCount(0);
};
/**
 * R1-03: the round a finished page opens with 接着复习 is whatever the server writes when the
 * button is pressed (SPEC §5.9), so it is read out of the session row (SPEC §5.7) after the
 * page shows that round — never predicted, and never read from the row the finished round left
 * behind: one browser has one row per day and its queue is updated in place.
 */
const lastSession = (): { sessionId: string; cursor: number; queue: string[] } => withE2EDb((db) => {
  const row = db.$client.prepare('select session_id, cursor, queue from review_sessions order by rowid desc limit 1')
    .get() as { session_id: string; cursor: number; queue: string } | undefined;
  if (!row) throw new Error('review_sessions has no row yet');
  return { sessionId: row.session_id, cursor: row.cursor, queue: JSON.parse(row.queue) as string[] };
});
const questionOf = (cardId: string): string | null => withE2EDb((db) =>
  (db.$client.prepare('select q from cards where id = ?').get(cardId) as { q: string } | undefined)?.q ?? null);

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
  let failDelete = true;
  await page.route('**/review/marked', async (route) => {
    if (failDelete && route.request().method() === 'POST' && route.request().headers()['next-action']) {
      failDelete = false;
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.getByTestId('mg-card-confirm-ok').click();
  await expect(page.getByTestId('mg-card-confirm')).toBeVisible();
  await expect(page.getByText('删除失败，请重试')).toBeVisible();
  await page.waitForTimeout(600);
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
  await expect(page.getByTestId('fx-clear')).toHaveAttribute('data-state', 'none');
  await expect(page.getByTestId('fx-clear-title')).toHaveText('没有等你处理的卡');
  await expect(page.getByTestId('fx-clear-body')).toBeVisible();
  await expect(page.getByTestId('fx-clear-home')).toBeVisible();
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
  let failSave = true;
  await page.route('**/review/marked', async (route) => {
    if (failSave && route.request().method() === 'POST' && route.request().headers()['next-action']) {
      failSave = false;
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.getByTestId('ed-save').click();
  await expect(page.getByTestId('ed-save-state')).toHaveText('保存失败，请重试');
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await expect(page.getByTestId('ed-q')).toHaveValue('改过的题目');
  await page.waitForTimeout(600);
  await page.getByTestId('ed-save').click();
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  await expect(page.getByTestId('fx-said')).toHaveCount(0);
  expect(await page.getByRole('status').last().innerText()).toContain('改好了，已放回复习');
  await expect(page.getByTestId('fx-clear')).toHaveAttribute('data-state', 'handled');
  await expect(page.getByTestId('fx-clear-go')).toContainText('接着复习');
  expect(withE2EDb((db) => (db.$client.prepare('select q, marked_at from cards where id = ?').get(card.id) as { q: string; marked_at: string | null }))).toEqual({ q: '改过的题目', marked_at: null });
});

test('B-FX-33 B-FX-38 B-FX-52 B-FX-53 B-FX-39 B-FX-40 shows 接着复习, keeps done numbers and handles failures', async ({ page }) => {
  // narrow to one due review card, and keep one more card of the same state out of the round
  const { card, spare } = withE2EDb((db) => {
    const queue = getReviewQueue(new Date(), db).queue;
    const keep = queue[0];
    if (!keep) throw new Error('B-FX-33 needs a due card in the seeded queue');
    db.$client.prepare('update cards set paused_at = ? where id <> ?').run(new Date().toISOString(), keep.id);
    const row = db.$client.prepare("select id from cards where id <> ? and status = 'adopted' and deleted_at is null and state in (1, 2, 3) and due <= ? order by due, id limit 1")
      .get(keep.id, new Date().toISOString()) as { id: string } | undefined;
    if (!row) throw new Error('B-FX-33 needs a second adopted card due today as the spare for 接着复习');
    return { card: keep, spare: row.id };
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toHaveText(card.q);
  await revealAndRate(page, '1');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 2 张');
  // R1-01: a card that is due today and not part of this round puts one card into 接着复习
  // whatever the last minutes of the day do to the requeued one (SPEC §5.9), so the whole
  // flow below is walked at every hour instead of only outside those minutes.
  withE2EDb((db) => db.$client.prepare('update cards set paused_at = null where id = ?').run(spare));
  await settle(page);
  // O-1: the day is taken right before the last rating, which is the instant 忘了's ten minutes
  // are counted from (SPEC §5.16). Taking it at the top of the test would also skip the count
  // whenever the round itself ran across local midnight.
  const day = localDayKey(new Date());
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="1"]').click();
  await expect(page.getByTestId('rv-done')).toBeVisible();
  await expect(page.getByTestId('rv-done-num').first()).toHaveText('1');
  await expect(page.getByTestId('fx-more')).toBeVisible();
  const left = leftOfRound(day);
  if (left !== null) {
    // §5.9: the spare, plus the requeued card exactly while its ten minutes stay inside today
    const requeuedToday = localDayKey(new Date(withE2EDb((db) =>
      (db.$client.prepare('select due from cards where id = ?').get(card.id) as { due: string }).due))) === day;
    expect(left).toBe(1 + Number(requeuedToday));
    await expect(page.getByTestId('fx-more')).toHaveText(`接着复习 ${left} 张`);
    await expect(page.getByTestId('sh-nav-badge')).toHaveText(String(left));
  }

  // the session the finished round left behind, for the fresh one 接着复习 must write below
  const finished = lastSession();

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
  // R1-03: the round fx-more opens is the one the server writes for what is due then (SPEC §5.9).
  // Wait for the page to show that round, then let the polled session row be the fresh one — a
  // new session id, an empty cursor, and the queue the page's own denominator counts, with the
  // card in front at its head. Reading the row before the click saw the finished round's queue
  // (2 cards all day) instead; in the last ten minutes of a day the new round holds only the
  // spare, which is when that older reading disagreed with the page.
  await expect(page.getByTestId('rv-prog-text')).toHaveText(/^今日一练 · 第 1 \/ \d+ 张$/);
  const shownQ = await page.getByTestId('rv-q').innerText();
  const shown = Number((/\/ (\d+) 张$/.exec(await page.getByTestId('rv-prog-text').innerText()) as RegExpExecArray)[1]);
  await expect.poll(() => {
    const session = lastSession();
    return {
      fresh: session.sessionId !== finished.sessionId,
      cursor: session.cursor,
      length: session.queue.length,
      first: session.queue[0] ? questionOf(session.queue[0]) : null,
    };
  }).toEqual({ fresh: true, cursor: 0, length: shown, first: shownQ });
});

test('B-FX-34 B-FX-36 returns a waiting card to the end of an unfinished round and keeps a finished round finished', async ({ page, browser }) => {
  const first = withE2EDb((db) => {
    const card = getReviewQueue(new Date(), db).queue[0]!;
    return card;
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toHaveText(first.q);
  await page.getByTestId('fx-mark').click();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 22 张');
  const nextQ = await page.getByTestId('rv-q').innerText();
  await page.goto('/lesson/' + encodeURIComponent(first.sourceId));
  await page.getByTestId('ls-card-head').filter({ hasText: first.q }).click();
  await page.getByTestId('mg-card-manage').first().click();
  await expect(page.getByTestId('fx-menu-back')).toBeVisible();
  await settle(page);
  await page.getByTestId('fx-menu-back').click();
  await expect(page.getByTestId('fx-card-marked')).toHaveCount(0);
  await expect.poll(() => withE2EDb((db) => {
    const row = db.$client.prepare('select queue, cursor from review_sessions order by rowid desc limit 1').get() as { queue: string; cursor: number };
    const queue = JSON.parse(row.queue) as string[];
    return { length: queue.length, last: queue.at(-1), count: queue.filter((id) => id === first.id).length, cursor: row.cursor };
  })).toEqual({ length: 23, last: first.id, count: 1, cursor: 0 });
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toHaveText(nextQ);
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');

  // finished round stays finished; the returned card comes with the next round
  withE2EDb((db) => {
    seedE2E();
    const queue = getReviewQueue(new Date(), db).queue;
    const keep = queue[0]!;
    const returned = queue[1]!;
    const now = new Date().toISOString();
    db.$client.prepare('update cards set paused_at = ? where id <> ? and id <> ?').run(now, keep.id, returned.id);
    db.$client.prepare('update cards set marked_at = ? where id = ?').run(now, returned.id);
  });
  const ctxC = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' });
  const pageC = await ctxC.newPage();
  try {
    await pageC.goto('/review');
    await expect(pageC.getByTestId('rv-q')).toBeVisible();
    await pageC.getByTestId('rv-reveal').click();
    await pageC.locator('[data-testid="rv-rate"][data-rating="3"]').click();
    await expect(pageC.getByTestId('rv-done-title')).toBeVisible();
    const finished = withE2EDb((db) => {
      const row = db.$client.prepare('select queue, cursor from review_sessions order by rowid desc limit 1').get() as { queue: string; cursor: number };
      return { queue: JSON.parse(row.queue) as string[], cursor: row.cursor };
    });
    expect(finished.cursor).toBe(finished.queue.length);
    const returnedRow = withE2EDb((db) => db.$client.prepare('select id, q from cards where marked_at is not null').get() as { id: string; q: string });
    await page.goto('/review/marked');
    await settle(page);
    await page.getByTestId('fx-row-back').click();
    await expect(page.getByTestId('fx-clear')).toBeVisible();
    await expect.poll(() => withE2EDb((db) => {
      const card = db.$client.prepare('select marked_at from cards where id = ?').get(returnedRow.id) as { marked_at: string | null };
      const row = db.$client.prepare('select queue, cursor from review_sessions order by rowid desc limit 1').get() as { queue: string; cursor: number };
      const queue = JSON.parse(row.queue) as string[];
      return { marked: card.marked_at, hasReturned: queue.includes(returnedRow.id), cursor: row.cursor, length: queue.length };
    })).toEqual({ marked: null, hasReturned: false, cursor: finished.cursor, length: finished.queue.length });
    await expect(pageC.getByTestId('rv-done-title')).toBeVisible();
    await pageC.reload();
    await expect(pageC.getByTestId('rv-q')).toHaveText(returnedRow.q);
  } finally {
    await ctxC.close();
  }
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
  // B-FX-47: after saving, reopening, reloading and leaving the lesson show empty fields
  await page.getByTestId('fx-write').first().click();
  await expect(page.getByTestId('ed-q')).toHaveValue('');
  await expect(page.getByTestId('ed-one')).toHaveValue('');
  await page.getByTestId('ed-cancel').click();
  await page.reload();
  await expect(own).toBeVisible();
  await page.getByTestId('fx-write').first().click();
  await expect(page.getByTestId('ed-q')).toHaveValue('');
  await expect(page.getByTestId('ed-one')).toHaveValue('');
  await page.getByTestId('ed-cancel').click();
  await page.goto('/library');
  await page.goto('/lesson/' + encodeURIComponent(source.id));
  await page.getByTestId('fx-write').first().click();
  await expect(page.getByTestId('ed-q')).toHaveValue('');
  await expect(page.getByTestId('ed-one')).toHaveValue('');
  await page.getByTestId('ed-cancel').click();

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
  let savePosts = 0;
  await page.route('**/lesson/**', async (route) => {
    if (route.request().method() === 'POST' && route.request().headers()['next-action']) {
      savePosts += 1;
      if (!held) {
        held = true;
        await gate.promise;
      }
    }
    await route.continue();
  });
  await page.getByTestId('ed-save').click();
  await expect.poll(() => held).toBe(true);
  expect(savePosts).toBe(1);
  await page.getByTestId('ed-save').click();
  await page.keyboard.press(`${MOD}+Enter`);
  await page.waitForTimeout(100);
  expect(savePosts).toBe(1);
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
  const doneDay = localDayKey(new Date());
  await setNow(2000);
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="1"]').click();
  await expect(page.getByTestId('rv-done')).toBeVisible();
  const doneLeft = leftOfRound(doneDay);
  if (doneLeft === 0) {
    // the last minutes of a local day: the two requeued cards are due tomorrow, so 接着复习 is absent
    await expectNoMoreToday(page);
  } else if (doneLeft) {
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
  }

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

test('B-FX-10 undoes the last rating from the completion card and counts it once', async ({ page }) => {
  const card = withE2EDb((db) => {
    const first = getReviewQueue(new Date(), db).queue[0]!;
    db.$client.prepare('update cards set paused_at = ? where id <> ?').run(new Date().toISOString(), first.id);
    return first;
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toHaveText(card.q);
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="3"]').click();
  await expect(page.getByTestId('rv-done-title')).toBeVisible();
  await expect(page.getByTestId('rv-done-num').first()).toHaveText('1');
  await expect(page.getByTestId('fx-undo')).toBeVisible();
  await settle(page);
  await page.getByTestId('fx-undo').click();
  await expect(page.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'undone');
  await expect(page.getByTestId('rv-done')).toHaveCount(0);
  await expect(page.getByTestId('rv-q')).toHaveText(card.q);
  await settle(page);
  await page.locator('[data-testid="rv-rate"][data-rating="3"]').click();
  await expect(page.getByTestId('rv-done-title')).toBeVisible();
  await expect(page.getByTestId('rv-done-num').first()).toHaveText('1');
});

test('B-FX-11 refused undo shows the refused layout without changing the card', async ({ page }) => {
  const card = firstQueueCard();
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toHaveText(card.q);
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="4"]').click();
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'rated');
  const nextQ = await page.getByTestId('rv-q').innerText();
  const dueBefore = withE2EDb((db) => (db.$client.prepare('select due from cards where id = ?').get(card.id) as { due: string }).due);
  withE2EDb((db) => db.$client.prepare('update cards set paused_at = ? where id = ?').run(new Date().toISOString(), card.id));
  await settle(page);
  await page.getByTestId('fx-undo').click();
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'refused');
  await expect(page.getByTestId('fx-step-text')).toHaveText('撤不回来了：后来又有别的改动');
  await expect(page.getByTestId('fx-undo')).toHaveCount(0);
  await expect(page.getByTestId('rv-q')).toHaveText(nextQ);
  expect(withE2EDb((db) => (db.$client.prepare('select due from cards where id = ?').get(card.id) as { due: string }).due)).toBe(dueBefore);
  await settle(page);
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="3"]').click();
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'rated');
  await expect(page.getByTestId('fx-step-text')).toHaveText('上一张评了「记得」');
});

test('B-FX-38 keeps the completion statistics while rows are handled below', async ({ page }) => {
  const { keep } = withE2EDb((db) => {
    const queue = getReviewQueue(new Date(), db).queue;
    const keepCard = queue[0]!;
    const waiting = queue.slice(1, 4);
    const base = Date.now();
    for (let i = 0; i < waiting.length; i += 1) {
      db.$client.prepare('update cards set marked_at = ? where id = ?').run(new Date(base + i).toISOString(), waiting[i]!.id);
    }
    const keepIds = new Set([keepCard.id, ...waiting.map((c) => c.id)]);
    for (const card of db.$client.prepare('select id from cards').all() as { id: string }[]) {
      if (!keepIds.has(card.id)) db.$client.prepare('update cards set paused_at = ? where id = ?').run(new Date().toISOString(), card.id);
    }
    return { keep: keepCard };
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toHaveText(keep.q);
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="3"]').click();
  await expect(page.getByTestId('rv-done-title')).toBeVisible();
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '3');
  const nums = await page.getByTestId('rv-done-num').allInnerTexts();
  await settle(page);
  await page.getByTestId('fx-row').first().getByTestId('fx-row-back').click();
  await expect(page.getByTestId('fx-said')).toHaveText('已放回复习');
  await expect(page.getByTestId('fx-more')).toHaveText('接着复习 1 张');
  expect(await page.getByTestId('rv-done-num').allInnerTexts()).toEqual(nums);
  await settle(page);
  await page.getByTestId('fx-row').first().getByTestId('fx-row-back').click();
  await expect(page.getByTestId('fx-more')).toHaveText('接着复习 2 张');
  expect(await page.getByTestId('rv-done-num').allInnerTexts()).toEqual(nums);
  await settle(page);
  await page.getByTestId('fx-row').first().getByTestId('fx-row-pause').click();
  await expect(page.getByTestId('fx-clear')).toBeVisible();
  expect(await page.getByTestId('rv-done-num').allInnerTexts()).toEqual(nums);
});

test('B-FX-39 edits normal, paused, waiting and own cards from 管理 and keeps schedule, section, place and pause', async ({ page }) => {
  const setup = withE2EDb((db) => {
    const queue = getReviewQueue(new Date(), db).queue;
    const normal = queue[0]!;
    const others = db.$client.prepare("select id from cards where source_id = ? and id <> ? and kind <> 'own' and status = 'adopted' and deleted_at is null and paused_at is null and marked_at is null order by idx, id limit 2").all(normal.sourceId, normal.id) as { id: string }[];
    const pausedId = others[0]!.id;
    const waitingId = others[1]!.id;
    setCardPaused(pausedId, true, db);
    setCardMarked(waitingId, new Date().toISOString(), db);
    const section = db.$client.prepare('select id, idx, title from lesson_sections where source_id = ? order by idx limit 1').get(normal.sourceId) as { id: string; idx: number; title: string };
    const ownId = crypto.randomUUID();
    saveOwnCard({
      id: ownId, sourceId: normal.sourceId, lessonSectionId: section.id, where: { n: section.idx, title: section.title },
      q: 'Own menu question', one: 'Own menu answer', pts: [], deep: '', now: new Date(),
    }, db);
    return { sourceId: normal.sourceId, normalId: normal.id, pausedId, waitingId, ownId };
  });
  const fieldsSql = 'select due, stability, difficulty_fsrs, scheduled_days, learning_steps, reps, lapses, state, last_review, lesson_section_id, where_kind, where_n, where_title, paused_at, marked_at, kind from cards where id = ?';
  const before = (id: string) => withE2EDb((db) => db.$client.prepare(fieldsSql).get(id) as Record<string, unknown>);
  const oneOf = (id: string) => withE2EDb((db) => (db.$client.prepare('select one from cards where id = ?').get(id) as { one: string }).one);
  const openCard = async (id: string) => {
    await page.goto('/lesson/' + encodeURIComponent(setup.sourceId));
    const el = page.locator(`[data-testid="ls-card"][data-card="${id}"]`);
    await el.locator('[data-testid="ls-card-head"]').click();
    await expect(el).toHaveAttribute('data-open', 'true');
    await settle(page);
    return el;
  };
  const editFromMenu = async (el: ReturnType<typeof page.locator>, change: () => Promise<void>) => {
    await el.getByTestId('mg-card-manage').click();
    await expect(page.getByTestId('fx-menu-edit')).toBeVisible();
    await page.getByTestId('fx-menu-edit').click();
    await expect(page.getByTestId('ed-dialog')).toHaveAttribute('data-mode', 'edit');
    await change();
    await page.getByTestId('ed-save').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="ed-dialog"]'));
  };

  // normal: emptying the selected 要点 tab falls back to 一句话, schedule/section/place/pause stay
  const normalBefore = before(setup.normalId);
  let el = await openCard(setup.normalId);
  await el.locator('[data-testid="an-tab"][data-tab="pts"]').click();
  await expect(el.locator('[data-testid="an-tab"][aria-selected="true"]')).toHaveAttribute('data-tab', 'pts');
  await editFromMenu(el, async () => {
    await page.getByTestId('ed-one').fill('Normal edited answer');
    await page.getByTestId('ed-pts').fill('');
  });
  await expect(el.locator('[data-testid="ls-card-body"]')).toContainText('Normal edited answer');
  await expect(el.locator('[data-testid="an-tab"][aria-selected="true"]')).toHaveAttribute('data-tab', 'one');
  await expect(el.getByTestId('an-pane')).toHaveAttribute('data-pane', 'one');
  expect(before(setup.normalId)).toEqual(normalBefore);
  expect(oneOf(setup.normalId)).toBe('Normal edited answer');

  // paused: pause and all placement/schedule fields stay
  const pausedBefore = before(setup.pausedId);
  expect(pausedBefore.paused_at).toEqual(expect.any(String));
  el = await openCard(setup.pausedId);
  await editFromMenu(el, async () => { await page.getByTestId('ed-one').fill('Paused edited answer'); });
  await expect(el.locator('[data-testid="ls-card-body"]')).toContainText('Paused edited answer');
  expect(before(setup.pausedId)).toEqual(pausedBefore);
  expect(oneOf(setup.pausedId)).toBe('Paused edited answer');

  // waiting: edit ends waiting; schedule/section/place/pause stay
  const waitingBefore = before(setup.waitingId);
  expect(waitingBefore.marked_at).toEqual(expect.any(String));
  el = await openCard(setup.waitingId);
  await editFromMenu(el, async () => { await page.getByTestId('ed-one').fill('Waiting edited answer'); });
  await expect(el.locator('[data-testid="ls-card-body"]')).toContainText('Waiting edited answer');
  expect(before(setup.waitingId)).toEqual({ ...waitingBefore, marked_at: null });
  expect(el.getByTestId('fx-card-marked')).toHaveCount(0);
  expect(oneOf(setup.waitingId)).toBe('Waiting edited answer');

  // own: no quote field, own kind stays, schedule/section/place/pause stay
  const ownBefore = before(setup.ownId);
  expect(ownBefore.kind).toBe('own');
  el = await openCard(setup.ownId);
  await el.getByTestId('mg-card-manage').click();
  await page.getByTestId('fx-menu-edit').click();
  await expect(page.getByTestId('ed-dialog')).toHaveAttribute('data-mode', 'edit');
  await expect(page.getByTestId('ed-quote')).toHaveCount(0);
  await page.getByTestId('ed-one').fill('Own edited answer');
  await page.getByTestId('ed-save').click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="ed-dialog"]'));
  await expect(el.locator('[data-testid="ls-card-body"]')).toContainText('Own edited answer');
  expect(before(setup.ownId)).toEqual(ownBefore);
  expect(oneOf(setup.ownId)).toBe('Own edited answer');
});

test('B-FX-40 backs, pauses, deletes waiting cards on the lesson page and shows back failure', async ({ page }) => {
  const cards = withE2EDb((db) => {
    const queue = getReviewQueue(new Date(), db).queue;
    const picked = [queue[0]!, queue[1]!, queue[2]!];
    const base = Date.now();
    picked.forEach((card, i) => db.$client.prepare('update cards set marked_at = ? where id = ?').run(new Date(base + i).toISOString(), card.id));
    return picked;
  });
  // back fails first, then succeeds with immediate chip removal
  await page.goto('/lesson/' + encodeURIComponent(cards[0]!.sourceId));
  await page.getByTestId('ls-card-head').filter({ hasText: cards[0]!.q }).click();
  await page.getByTestId('mg-card-manage').first().click();
  await expect(page.getByTestId('fx-menu-back')).toBeVisible();
  let failBack = true;
  await page.route('**/lesson/**', async (route) => {
    if (failBack && route.request().method() === 'POST' && route.request().headers()['next-action']) {
      failBack = false;
      await route.abort();
      return;
    }
    await route.continue();
  });
  await settle(page);
  await page.getByTestId('fx-menu-back').click();
  await expect(page.getByText('放回失败，请重试')).toBeVisible();
  const firstCardEl = page.locator(`[data-testid="ls-card"][data-card="${cards[0]!.id}"]`);
  await expect(firstCardEl.getByTestId('fx-card-marked')).toBeVisible();
  await settle(page);
  await firstCardEl.getByTestId('mg-card-manage').click();
  await page.getByTestId('fx-menu-back').click();
  await expect(firstCardEl.getByTestId('fx-card-marked')).toHaveCount(0);
  expect(withE2EDb((db) => (db.$client.prepare('select marked_at from cards where id = ?').get(cards[0]!.id) as { marked_at: string | null }).marked_at)).toBeNull();
  // pause waiting card ends waiting and never shows both chips
  await page.goto('/lesson/' + encodeURIComponent(cards[1]!.sourceId));
  await page.getByTestId('ls-card-head').filter({ hasText: cards[1]!.q }).click();
  await page.getByTestId('mg-card-manage').first().click();
  await settle(page);
  await page.getByRole('menuitem').filter({ hasText: '暂停卡片' }).click();
  const pausedCard = page.locator('[data-testid="ls-card"]').filter({ hasText: cards[1]!.q }).first();
  await expect(pausedCard.getByTestId('mg-card-paused')).toBeVisible();
  await expect(pausedCard.getByTestId('fx-card-marked')).toHaveCount(0);
  expect(withE2EDb((db) => db.$client.prepare('select paused_at, marked_at from cards where id = ?').get(cards[1]!.id))).toMatchObject({ paused_at: expect.any(String), marked_at: null });
  // delete waiting card from the menu
  await page.goto('/lesson/' + encodeURIComponent(cards[2]!.sourceId));
  await page.getByTestId('ls-card-head').filter({ hasText: cards[2]!.q }).click();
  await page.getByTestId('mg-card-manage').first().click();
  await settle(page);
  await page.getByRole('menuitem').filter({ hasText: '删除卡片' }).click();
  await expect(page.getByTestId('mg-card-confirm')).toBeVisible();
  await settle(page);
  await page.getByTestId('mg-card-confirm-ok').click();
  await expect(page.getByTestId('ls-card-head').filter({ hasText: cards[2]!.q })).toHaveCount(0);
  expect(withE2EDb((db) => (db.$client.prepare('select deleted_at, marked_at from cards where id = ?').get(cards[2]!.id) as { deleted_at: string | null; marked_at: string | null }))).toMatchObject({ deleted_at: expect.any(String), marked_at: null });
});

test('B-FX-46 write card reports failure and lost answer without losing text or duplicating', async ({ page }) => {
  const source = withE2EDb((db) => db.$client.prepare('select id from sources order by created_at limit 1').get() as { id: string });
  await page.goto('/lesson/' + encodeURIComponent(source.id));
  await page.getByTestId('fx-write').first().click();
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await settle(page);
  await page.getByTestId('ed-q').fill('失败重试卡');
  await page.getByTestId('ed-one').fill('失败重试答案');
  let failOnce = true;
  await page.route('**/lesson/**', async (route) => {
    if (failOnce && route.request().method() === 'POST' && route.request().headers()['next-action']) {
      failOnce = false;
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.getByTestId('ed-save').click();
  await expect(page.getByTestId('ed-save-state')).toHaveText('保存失败，请重试');
  await expect(page.getByTestId('ed-q')).toHaveValue('失败重试卡');
  await page.waitForTimeout(600);
  await page.getByTestId('ed-save').click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="ed-dialog"]'));
  expect(withE2EDb((db) => (db.$client.prepare("select count(*) as n from cards where kind = 'own' and q = '失败重试卡'").get() as { n: number }).n)).toBe(1);

  // lost answer: server commits but the response never arrives; retry uses the same id
  await page.goto('/lesson/' + encodeURIComponent(source.id));
  await page.getByTestId('fx-write').first().click();
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await settle(page);
  await page.getByTestId('ed-q').fill('丢回应卡');
  await page.getByTestId('ed-one').fill('丢回应答案');
  let lostOnce = true;
  await page.route('**/lesson/**', async (route) => {
    if (lostOnce && route.request().method() === 'POST' && route.request().headers()['next-action']) {
      lostOnce = false;
      await route.fetch();
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.getByTestId('ed-save').click();
  await expect(page.getByTestId('ed-save-state')).toHaveText('保存失败，请重试');
  await expect(page.getByTestId('ed-q')).toHaveValue('丢回应卡');
  await page.waitForTimeout(600);
  await page.getByTestId('ed-save').click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="ed-dialog"]'));
  expect(withE2EDb((db) => (db.$client.prepare("select count(*) as n from cards where kind = 'own' and q = '丢回应卡'").get() as { n: number }).n)).toBe(1);
});

test('B-FX-46 write card reports sectionGone and sourceGone and keeps text', async ({ page }) => {
  const source = withE2EDb((db) => db.$client.prepare('select id from sources order by created_at limit 1').get() as { id: string });
  await page.goto('/lesson/' + encodeURIComponent(source.id));
  await page.getByTestId('fx-write').nth(1).click();
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await settle(page);
  await page.getByTestId('ed-q').fill('节消失卡');
  await page.getByTestId('ed-one').fill('节消失答案');
  const ns1 = crypto.randomUUID(); const ns2 = crypto.randomUUID();
  withE2EDb((db) => {
    db.$client.prepare('update cards set lesson_section_id = null where source_id = ?').run(source.id);
    db.$client.prepare('delete from lesson_sections where source_id = ?').run(source.id);
    db.$client.prepare('insert into lesson_sections (id, source_id, idx, title) values (?, ?, 1, ?)').run(ns1, source.id, '新节一');
    db.$client.prepare('insert into lesson_sections (id, source_id, idx, title) values (?, ?, 2, ?)').run(ns2, source.id, '新节二');
    db.$client.prepare('update cards set lesson_section_id = ? where source_id = ?').run(ns2, source.id);
  });
  await page.getByTestId('ed-save').click();
  await expect(page.getByTestId('ed-save-state')).toHaveText('保存失败：这一节已经不在了。关掉后到别的节写，内容还在');
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await expect(page.getByTestId('ls-sec-title').filter({ hasText: '新节二' })).toBeVisible();
  await page.getByTestId('ed-cancel').click();
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  await settle(page);
  await page.getByTestId('fx-write').first().click();
  await expect(page.getByTestId('ed-q')).toHaveValue('节消失卡');
  await settle(page);
  await page.getByTestId('ed-save').click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="ed-dialog"]'));
  expect(withE2EDb((db) => (db.$client.prepare("select count(*) as n from cards where kind = 'own' and q = '节消失卡'").get() as { n: number }).n)).toBe(1);

  // source gone: text stays, the page behind does not refresh to a not-found view
  await settle(page);
  await page.getByTestId('fx-write').first().click();
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await settle(page);
  await page.getByTestId('ed-q').fill('源消失卡');
  await page.getByTestId('ed-one').fill('源消失答案');
  withE2EDb((db) => { db.$client.prepare('delete from sources where id = ?').run(source.id); });
  await page.getByTestId('ed-save').click();
  await expect(page.getByTestId('ed-save-state')).toHaveText('保存失败：这份资料已经删掉了');
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await expect(page.getByTestId('ed-q')).toHaveValue('源消失卡');
});

test('B-FX-52 marks the only new card with another behind the daily limit and returns a card below empty', async ({ page }) => {
  withE2EDb((db) => {
    db.$client.prepare("insert or replace into settings (id, theme, font_scale, daily_new_limit, max_interval_days, updated_at) values (1, 'system', 1, 1, 365, ?)").run(new Date().toISOString());
    db.$client.prepare('update cards set paused_at = ? where (state is null or state <> 0)').run(new Date().toISOString());
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toBeVisible();
  const firstNew = await page.getByTestId('rv-q').innerText();
  await page.getByTestId('fx-mark').click();
  await expect(page.getByTestId('rv-empty-title')).toHaveText('今天有 1 张卡片该复习了');
  await expect(page.getByTestId('fx-more')).toHaveText('接着复习 1 张');
  await expect(page.getByTestId('rv-empty-import')).toHaveCount(0);
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('1');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '1');
  await settle(page);
  await page.getByTestId('fx-more').click();
  await expect(page.getByTestId('rv-q')).not.toHaveText(firstNew);
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 1 张');

  withE2EDb((db) => {
    seedE2E();
    const cards = getReviewQueue(new Date(), db).queue;
    const now = new Date().toISOString();
    for (const card of cards) db.$client.prepare('update cards set marked_at = ? where id = ?').run(now, card.id);
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-empty-title')).toHaveText('今天没有要复习的卡片');
  await expect(page.getByTestId('fx-list')).not.toHaveCount(0);
  await settle(page);
  await page.getByTestId('fx-row').first().getByTestId('fx-row-back').click();
  await expect(page.getByTestId('rv-empty-title')).toHaveText('今天有 1 张卡片该复习了');
  await expect(page.getByTestId('rv-empty-body')).toHaveCount(0);
  await expect(page.getByTestId('rv-empty-import')).toHaveCount(0);
  await expect(page.getByTestId('fx-more')).toHaveText('接着复习 1 张');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('1');
});

test('B-FX-54 source delete counts two non-deleted own cards and removes all traces', async ({ page }) => {
  const source = withE2EDb((db) => {
    const row = db.$client.prepare('select id, title from sources order by created_at limit 1').get() as { id: string; title: string };
    const section = db.$client.prepare('select id, idx, title from lesson_sections where source_id = ? order by idx limit 1').get(row.id) as { id: string; idx: number; title: string };
    const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    ids.forEach((id, i) => saveOwnCard({
      id, sourceId: row.id, lessonSectionId: section.id, where: { n: section.idx, title: section.title },
      q: `Own card ${i + 1}`, one: `Answer ${i + 1}`, pts: [], deep: '', now: new Date(Date.now() + i),
    }, db));
    setCardPaused(ids[0]!, true, db);
    setCardMarked(ids[1]!, new Date().toISOString(), db);
    softDeleteCard(row.id, ids[2]!, db);
    return row;
  });
  await page.goto('/library');
  await page.locator(`[data-testid="mg-source-row"][data-source-id="${source.id}"] [data-testid="mg-source-manage"]`).click();
  await page.getByRole('menuitem').filter({ hasText: '删除来源' }).click();
  await expect(page.getByTestId('fx-source-own')).toHaveText('其中 2 张是你自己写的，重新导入也找不回来。');
  await settle(page);
  await page.getByTestId('mg-source-confirm-ok').click();
  await expect(page.getByTestId('mg-source-confirm')).toHaveCount(0);
  expect(withE2EDb((db) => (db.$client.prepare('select count(*) as n from cards where source_id = ?').get(source.id) as { n: number }).n)).toBe(0);
  await page.goto('/review/marked');
  await expect(page.getByTestId('fx-clear-title')).toHaveText('没有等你处理的卡');
  const lesson = await page.request.get('/lesson/' + encodeURIComponent(source.id));
  expect(lesson.status()).toBe(404);
});

test('B-FX-69 undo, 接着复习 and list row buttons send immediately while a follow-up is pending', async ({ page, browser }) => {
  // seed a source text so the followup can succeed
  const first = firstQueueCard();
  const sourceText = `Redis 持久化有两种方式。开启混合持久化后，AOF 重写时会先把当前数据以 RDB 格式写入文件开头。${first.quote}`;
  withE2EDb((db) => {
    db.$client.prepare('insert or replace into source_texts (source_id, text, chars) values (?, ?, ?)').run(first.sourceId, sourceText, sourceText.length);
    db.$client.prepare('insert or replace into source_sections (id, source_id, idx, title, start, end, page_start, page_end) values (?, ?, 1, ?, 0, ?, null, null)').run('fu-r1-section', first.sourceId, 'Redis 持久化', sourceText.length);
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toHaveText(first.q);
  await page.getByTestId('rv-reveal').click();
  await page.locator('[data-testid="rv-rate"][data-rating="3"]').click();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
  await page.getByTestId('rv-reveal').click();
  const chip = page.getByTestId('an-fu-chip').first();
  await expect(chip).toBeVisible();
  let held = false;
  const release = Promise.withResolvers<void>();
  await page.route('**/api/followups', async (route) => {
    if (!held) {
      held = true;
      const upstream = await route.fetch();
      await release.promise;
      await route.fulfill({ response: upstream });
      return;
    }
    await route.continue();
  });
  const followupResponse = page.waitForResponse((response) => response.url().endsWith('/api/followups'));
  await chip.click();
  await expect.poll(() => held).toBe(true);
  const undoResponse = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/review'));
  await page.keyboard.press(`${MOD}+z`);
  await undoResponse;
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'undone');
  release.resolve();
  expect((await followupResponse).status()).toBe(200);
  await expect.poll(() => withE2EDb((db) => (db.$client.prepare("select count(*) as n from cards where followup_key is not null and status = 'pending'").get() as { n: number }).n)).toBe(1);

  // pending follow-up in another browser while this browser clicks 接着复习 and a list row button
  withE2EDb(() => { seedE2E(); });
  const sourceId = withE2EDb((db) => db.$client.prepare('select source_id from cards order by rowid limit 1').get() as { source_id: string }).source_id;
  const fuText = `Redis 持久化有两种方式。开启混合持久化后，AOF 重写时会先把当前数据以 RDB 格式写入文件开头。`;
  const quote = withE2EDb((db) => (db.$client.prepare('select quote from cards order by rowid limit 1').get() as { quote: string }).quote);
  withE2EDb((db) => {
    db.$client.prepare('insert or replace into source_texts (source_id, text, chars) values (?, ?, ?)').run(sourceId, `${fuText}${quote}`, fuText.length + quote.length);
    db.$client.prepare('insert or replace into source_sections (id, source_id, idx, title, start, end, page_start, page_end) values (?, ?, 1, ?, 0, ?, null, null)').run('fu-r1b-section', sourceId, 'Redis 持久化', fuText.length + quote.length);
  });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' });
  const pageB = await ctxB.newPage();
  try {
    await pageB.goto('/review');
    await pageB.getByTestId('rv-q').waitFor();
    await pageB.getByTestId('rv-reveal').click();
    let heldB = false;
    const releaseB = Promise.withResolvers<void>();
    await pageB.route('**/api/followups', async (route) => {
      if (!heldB) {
        heldB = true;
        const upstream = await route.fetch();
        await releaseB.promise;
        await route.fulfill({ response: upstream });
        return;
      }
      await route.continue();
    });
    const fuRespB = pageB.waitForResponse((response) => response.url().endsWith('/api/followups'));
    await pageB.getByTestId('an-fu-chip').first().click();
    await expect.poll(() => heldB).toBe(true);

    // fx-more on this page
    const card = firstQueueCard();
    withE2EDb((db) => {
      db.$client.prepare('update cards set paused_at = ? where id <> ?').run(new Date().toISOString(), card.id);
    });
    await page.goto('/review');
    await expect(page.getByTestId('rv-q')).toHaveText(card.q);
    await page.getByTestId('rv-reveal').click();
    await page.locator('[data-testid="rv-rate"][data-rating="1"]').click();
    await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 2 张');
    const day = localDayKey(new Date());
    await page.getByTestId('rv-reveal').click();
    await page.locator('[data-testid="rv-rate"][data-rating="1"]').click();
    await expect(page.getByTestId('rv-done-title')).toBeVisible();
    const left = leftOfRound(day);
    if (left === 0) {
      // the last minutes of a local day: the two requeued cards are due tomorrow, so 接着复习 is absent
      await expectNoMoreToday(page);
    } else if (left) {
      await expect(page.getByTestId('fx-more')).toBeVisible();
      await settle(page);
      await page.getByTestId('fx-more').click();
      await expect(page.getByTestId('rv-q')).toBeVisible();
    }
    expect(heldB).toBe(true);

    // list row button on /review/marked
    const waiting = withE2EDb((db) => {
      const next = db.$client.prepare('select id from cards where id <> ? limit 1').get(card.id) as { id: string };
      db.$client.prepare('update cards set paused_at = null, marked_at = ? where id = ?').run(new Date().toISOString(), next.id);
      return next;
    });
    void waiting;
    await page.goto('/review/marked');
    await expect(page.getByTestId('fx-list')).toBeVisible();
    await settle(page);
    await page.getByTestId('fx-row').first().getByTestId('fx-row-pause').click();
    await expect(page.getByTestId('fx-clear')).toBeVisible();
    expect(heldB).toBe(true);
    releaseB.resolve();
    expect((await fuRespB).status()).toBe(200);
  } finally {
    await ctxB.close();
  }
});


test('D-1 IF-21 AD-6 a due response that arrives after leaving uses the current pathname', async ({ page }) => {
  await page.goto('/review');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('23');
  await settle(page);
  let armed = false;
  const arrived = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route('**/review', async (route) => {
    const request = route.request();
    if (armed && request.method() === 'POST' && request.headers()['next-action']) {
      arrived.resolve();
      await release.promise;
      await route.continue();
      return;
    }
    await route.continue();
  });
  await page.getByTestId('rv-reveal').click();
  armed = true;
  await page.locator('[data-testid="rv-rate"][data-rating="4"]').evaluate((el) => (el as HTMLElement).click());
  await arrived.promise;
  await page.getByTestId('sh-nav-item').filter({ hasText: '今日' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByTestId('td-title')).toHaveText('今天有 23 张卡片该复习了');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('23');
  release.resolve();
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('22');
  await expect(page.getByTestId('td-title')).toHaveText('今天有 22 张卡片该复习了');
});

test('D-1 AD-6 a marked-page row response arriving on /review does not refresh /review', async ({ page }) => {
  const first = firstQueueCard();
  withE2EDb((db) => {
    db.$client.prepare('update cards set marked_at = ? where id = ?').run(new Date().toISOString(), first.id);
  });
  await page.goto('/review/marked');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '1');
  await settle(page);
  let armed = false;
  const arrived = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route('**/review/marked', async (route) => {
    const request = route.request();
    if (armed && request.method() === 'POST' && request.headers()['next-action']) {
      arrived.resolve();
      await release.promise;
      await route.continue();
      return;
    }
    await route.continue();
  });
  armed = true;
  await page.getByTestId('fx-row-back').evaluate((el) => (el as HTMLElement).click());
  await arrived.promise;
  await page.getByTestId('sh-nav-item').filter({ hasText: '复习' }).click();
  await expect(page).toHaveURL('/review');
  await expect(page.getByTestId('rv-q')).toBeVisible();
  await settle(page);
  let refreshRequests = 0;
  const listener = (request: import('@playwright/test').Request) => {
    if (request.method() === 'GET' && new URL(request.url()).pathname === '/review' && request.headers()['rsc']) refreshRequests += 1;
  };
  page.on('request', listener);
  release.resolve();
  await page.waitForTimeout(400);
  page.off('request', listener);
  expect(refreshRequests).toBe(0);
});

test('D-2 a boot mark that turns stale arms the half-second click guard', async ({ page, browser }) => {
  const first = firstQueueCard();
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let posts = 0;
  await page.route('**/review', async (route) => {
    const request = route.request();
    if (request.method() === 'POST' && request.headers()['next-action']) {
      posts += 1;
      if (posts === 2) {
        held.resolve();
        await release.promise;
      }
    }
    await route.continue();
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-q')).toHaveText(first.q);
  await held.promise;
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' });
  const pageB = await ctxB.newPage();
  try {
    await pageB.goto('/review');
    await expect(pageB.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
    await expect(pageB.getByTestId('rv-q')).toHaveText(first.q);
    await pageB.getByTestId('fx-mark').click();
    await expect(pageB.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked');
    await page.getByTestId('fx-mark').click();
    release.resolve();
    await page.waitForFunction(() => document.querySelector('[data-testid="fx-step"]')?.getAttribute('data-state') === 'mark-stale');
    const prevented = await page.getByTestId('fx-mark').evaluate((el) => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(prevented).toBe(true);
    await page.waitForTimeout(150);
    const next = withE2EDb((db) => getReviewQueue(new Date(), db).queue[0]!);
    expect(withE2EDb((db) => (db.$client.prepare('select marked_at from cards where id = ?').get(next.id) as { marked_at: string | null }).marked_at)).toBeNull();
    await expect(page.getByTestId('rv-q')).toHaveText(next.q);
  } finally {
    await ctxB.close();
  }
});

test('D-3 a new own-card refresh keeps focus in an open card menu', async ({ page }) => {
  const source = withE2EDb((db) => db.$client.prepare('select id from sources order by created_at limit 1').get() as { id: string });
  await page.goto('/lesson/' + encodeURIComponent(source.id));
  await page.getByTestId('fx-write').first().click();
  await expect(page.getByTestId('ed-q')).toBeFocused();
  await page.getByTestId('ed-q').fill('D3 自写题目');
  await page.getByTestId('ed-one').fill('D3 自写答案');
  const arrived = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let held = false;
  await page.route('**/lesson/**', async (route) => {
    const request = route.request();
    if (request.method() === 'GET' && request.headers()['rsc'] && !held) {
      held = true;
      arrived.resolve();
      await release.promise;
    }
    await route.continue();
  });
  await page.getByTestId('ed-save').click();
  await expect.poll(() => held).toBe(true);
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  await page.getByTestId('ls-card-head').first().click();
  await page.getByTestId('mg-card-manage').first().click();
  await expect(page.getByTestId('fx-menu-edit')).toBeFocused();
  release.resolve();
  await expect(page.locator('[data-testid="ls-card"]').filter({ hasText: 'D3 自写题目' })).toBeVisible();
  await page.waitForTimeout(150);
  await expect(page.getByTestId('fx-menu-edit')).toBeVisible();
  await expect(page.getByTestId('fx-menu-edit')).toBeFocused();
});


test('R1-01 after the first handled row a server refresh keeps the local list and said', async ({ page }) => {
  const ids = withE2EDb((db) => {
    const queue = getReviewQueue(new Date(), db).queue;
    const [a, b, c] = queue;
    db.$client.prepare('update cards set marked_at = ? where id = ?').run('2026-12-28T10:00:00.000Z', a!.id);
    db.$client.prepare('update cards set marked_at = ? where id = ?').run('2026-12-28T10:01:00.000Z', b!.id);
    return { a: a!, b: b!, c: c! };
  });
  await page.goto('/review/marked');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '2');
  await settle(page);
  withE2EDb((db) => {
    db.$client.prepare('update cards set marked_at = ? where id = ?').run('2026-12-28T10:02:00.000Z', ids.c.id);
  });
  await page.getByTestId('fx-row-back').first().click();
  await expect(page.getByTestId('fx-said')).toHaveText('已放回复习');
  await page.waitForTimeout(700);
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '1');
  expect(await page.getByTestId('fx-row').evaluateAll((els) => els.map((el) => el.getAttribute('data-card')))).toEqual([ids.b.id]);
  await expect(page.getByTestId('fx-row').filter({ hasText: ids.c.q })).toHaveCount(0);
  await expect(page.getByTestId('fx-said')).toHaveText('已放回复习');
});

test('B-FX-19 Cmd+Z is left to the browser in guarded cases and only undoes typing in rv-input', async ({ page }) => {
  await openReview(page);
  const firstQ = await page.getByTestId('rv-q').innerText();
  const dispatchZ = (opts: { shiftKey?: boolean; altKey?: boolean; repeat?: boolean; isComposing?: boolean; keyCode?: number } = {}) =>
    page.evaluate(({ mod, o }) => {
      const event = new KeyboardEvent('keydown', {
        key: 'z', code: 'KeyZ', metaKey: mod === 'Meta', ctrlKey: mod === 'Control',
        shiftKey: !!o.shiftKey, altKey: !!o.altKey, repeat: !!o.repeat, isComposing: !!o.isComposing,
        bubbles: true, cancelable: true,
      });
      if (o.keyCode !== undefined) Object.defineProperty(event, 'keyCode', { get: () => o.keyCode });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    }, { mod: MOD, o: opts });
  // no fx-undo: left to the browser and nothing changes
  expect(await page.getByTestId('fx-undo').count()).toBe(0);
  expect(await dispatchZ()).toBe(false);
  await expect(page.getByTestId('rv-q')).toHaveText(firstQ);
  await page.getByTestId('fx-mark').click();
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked');
  const nextQ = await page.getByTestId('rv-q').innerText();
  await settle(page);
  for (const opts of [{ shiftKey: true }, { altKey: true }, { repeat: true }, { isComposing: true }, { keyCode: 229 }]) {
    expect(await dispatchZ(opts)).toBe(false);
    await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked');
    await expect(page.getByTestId('rv-q')).toHaveText(nextQ);
  }
  await page.evaluate(() => {
    const d = document.createElement('div'); d.id = 'z-dialog'; d.setAttribute('role', 'dialog'); document.body.appendChild(d);
  });
  expect(await dispatchZ()).toBe(false);
  await page.evaluate(() => document.getElementById('z-dialog')?.remove());
  await page.evaluate(() => {
    const m = document.createElement('div'); m.id = 'z-menu'; m.setAttribute('role', 'menu'); document.body.appendChild(m);
  });
  expect(await dispatchZ()).toBe(false);
  await page.evaluate(() => document.getElementById('z-menu')?.remove());
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked');
  await expect(page.getByTestId('rv-q')).toHaveText(nextQ);

  // in rv-input only the typing is undone by the browser
  await page.getByTestId('rv-input').fill('abc');
  await expect(page.getByTestId('rv-input')).toHaveValue('abc');
  await page.keyboard.press(`${MOD}+z`);
  await expect(page.getByTestId('rv-input')).toHaveValue('');
  await expect(page.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked');
  await expect(page.getByTestId('rv-q')).toHaveText(nextQ);

  // outside the input the same key undoes the last step
  await page.getByTestId('rv-q').focus();
  await page.keyboard.press(`${MOD}+z`);
  await expect(page.getByTestId('fx-step')).toHaveCount(0);
  await expect(page.getByTestId('rv-q')).toHaveText(firstQ);
});

test('B-FX-50 draft dialog ignores input-method Esc, closes at once during save and still reaches the row', async ({ page }) => {
  const TEXT = 'TCP 建立连接需要三次握手：客户端发送 SYN，服务端回复 SYN-ACK，客户端再发送 ACK。\n\n'
    + 'HTTP 缓存分为强缓存和协商缓存。强缓存直接使用本地副本，协商缓存会用 ETag 向服务器确认。\n\n'
    + 'CDN 边缘节点未命中时会回源，回源会增加延迟和源站压力。合理的缓存策略可以显著降低回源率。\n\n'
    + '这份资料用于导入流程测试，内容足够长，能够通过粘贴正文的最短长度限制。'
    + '补充说明：连接建立后还要处理重传、滑动窗口与拥塞控制；缓存策略也需要结合业务选择。'
    + '继续补充更多正文内容，确保非空白字符数超过两百。';
  await page.goto('/import');
  await page.getByTestId('im-mode-text').click();
  await page.getByTestId('im-text').fill(TEXT);
  await page.getByTestId('im-run').click();
  await expect(page).toHaveURL(/\/import\?source=/);
  await expect(page.getByTestId('im-dr-row').first()).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('im-dr-edit').first().click();
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await expect(page.getByTestId('ed-dialog')).not.toHaveAttribute('data-mode', 'edit');
  await page.getByTestId('ed-q').fill('草稿保存题');
  await page.getByTestId('ed-q').dispatchEvent('keydown', { key: 'Escape', keyCode: 229, isComposing: true, bubbles: true });
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await page.getByTestId('ed-q').dispatchEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true });
  await expect(page.getByTestId('ed-dialog')).toBeVisible();

  const gate = Promise.withResolvers<void>();
  let held = false;
  let posts = 0;
  await page.route('**/import**', async (route) => {
    if (route.request().method() === 'POST' && route.request().headers()['next-action']) {
      posts += 1;
      if (!held) {
        held = true;
        await gate.promise;
      }
    }
    await route.continue();
  });
  await page.getByTestId('ed-save').click();
  await expect.poll(() => held).toBe(true);
  expect(posts).toBe(1);
  await page.getByTestId('ed-save').click();
  await page.waitForTimeout(100);
  expect(posts).toBe(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  gate.resolve();
  await expect(page.getByTestId('im-dr-q').filter({ hasText: '草稿保存题' })).toHaveCount(1);
});


test('D-01 FX-NOTICE uses TD-REC-ROW ink, mute and accent colors without underline', async ({ page }) => {
  withE2EDb((db) => {
    const card = getReviewQueue(new Date(), db).queue[0]!;
    setCardMarked(card.id, new Date().toISOString(), db);
  });
  await page.goto('/');
  await expect(page.getByTestId('fx-notice')).toBeVisible();
  const styles = await page.evaluate(() => {
    const probe = document.createElement('div');
    document.body.appendChild(probe);
    const token = (name: string) => {
      probe.style.color = `var(${name})`;
      return getComputedStyle(probe).color;
    };
    const read = (id: string) => {
      const style = getComputedStyle(document.querySelector(`[data-testid="${id}"]`)!);
      return { color: style.color, line: style.textDecorationLine };
    };
    const result = {
      ink: token('--sx-ink'), mute: token('--sx-mute'), accent: token('--sx-accent'),
      text: read('fx-notice-text'), hint: read('fx-notice-hint'), go: read('fx-notice-go'), notice: read('fx-notice'),
    };
    probe.remove();
    return result;
  });
  expect(styles.text).toEqual({ color: styles.ink, line: 'none' });
  expect(styles.hint).toEqual({ color: styles.mute, line: 'none' });
  expect(styles.go).toEqual({ color: styles.accent, line: 'none' });
  expect(styles.notice.line).toBe('none');
});


test('B-FX-29 handled elsewhere and lost-answer rows leave without extra writes and announce the right result', async ({ page }) => {
  const ids = withE2EDb((db) => {
    const queue = getReviewQueue(new Date(), db).queue;
    const picked = queue.slice(0, 6);
    picked.forEach((card, index) => {
      db.$client.prepare('update cards set marked_at = ? where id = ?').run(`2026-12-28T11:0${index}:00.000Z`, card.id);
    });
    return picked;
  });
  await page.goto('/review/marked');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '6');
  await settle(page);
  let dropNext = false;
  await page.route('**/review/marked', async (route) => {
    const request = route.request();
    if (dropNext && request.method() === 'POST' && request.headers()['next-action']) {
      dropNext = false;
      await route.fetch();
      await route.abort();
      return;
    }
    await route.continue();
  });
  const row = (id: string) => page.locator(`[data-testid="fx-row"][data-card="${id}"]`);

  // back on a card already back in review: idempotent, says back, writes nothing
  withE2EDb((db) => setCardMarked(ids[0]!.id, null, db));
  await row(ids[0]!.id).getByTestId('fx-row-back').click();
  await expect(page.getByTestId('fx-said')).toHaveAttribute('data-state', 'back');
  await expect(page.getByTestId('fx-said')).toHaveText('已放回复习');
  await expect(row(ids[0]!.id)).toHaveCount(0);
  expect(withE2EDb((db) => db.$client.prepare('select marked_at, paused_at, deleted_at from cards where id = ?').get(ids[0]!.id))).toEqual({ marked_at: null, paused_at: null, deleted_at: null });

  // pause on a card already returned elsewhere: gone, and it stays un-paused
  withE2EDb((db) => setCardMarked(ids[1]!.id, null, db));
  await settle(page);
  await row(ids[1]!.id).getByTestId('fx-row-pause').click();
  await expect(page.getByTestId('fx-said')).toHaveAttribute('data-state', 'gone');
  await expect(page.getByTestId('fx-said')).toHaveText('这张卡已经在别处处理过了');
  await expect(row(ids[1]!.id)).toHaveCount(0);
  expect(withE2EDb((db) => db.$client.prepare('select marked_at, paused_at, deleted_at from cards where id = ?').get(ids[1]!.id))).toEqual({ marked_at: null, paused_at: null, deleted_at: null });

  // delete on a card paused elsewhere: gone, and it stays paused instead of deleted
  withE2EDb((db) => setCardPaused(ids[2]!.id, true, db));
  await settle(page);
  await row(ids[2]!.id).getByTestId('fx-row-delete').click();
  await expect(page.getByTestId('mg-card-confirm')).toBeVisible();
  await settle(page);
  await page.getByTestId('mg-card-confirm-ok').click();
  await expect(page.getByTestId('mg-card-confirm')).toHaveCount(0);
  await expect(page.getByTestId('fx-said')).toHaveAttribute('data-state', 'gone');
  await expect(row(ids[2]!.id)).toHaveCount(0);
  expect(withE2EDb((db) => db.$client.prepare('select marked_at, paused_at, deleted_at from cards where id = ?').get(ids[2]!.id))).toMatchObject({ paused_at: expect.any(String), deleted_at: null });

  // lost pause answer: first write lands but reply is cut, retry says paused without a new failure
  dropNext = true;
  await settle(page);
  await row(ids[3]!.id).getByTestId('fx-row-pause').click();
  await expect(page.getByTestId('fx-row-err')).toHaveText('暂停失败，请重试');
  expect(withE2EDb((db) => db.$client.prepare('select paused_at from cards where id = ?').get(ids[3]!.id))).toMatchObject({ paused_at: expect.any(String) });
  await settle(page);
  await row(ids[3]!.id).getByTestId('fx-row-pause').click();
  await expect(page.getByTestId('fx-said')).toHaveAttribute('data-state', 'paused');
  await expect(page.getByTestId('fx-said')).toHaveText('已暂停');
  await expect(row(ids[3]!.id)).toHaveCount(0);

  // lost delete answer: first write lands but reply is cut, retry says deleted
  dropNext = true;
  await settle(page);
  await row(ids[4]!.id).getByTestId('fx-row-delete').click();
  await expect(page.getByTestId('mg-card-confirm')).toBeVisible();
  await settle(page);
  await page.getByTestId('mg-card-confirm-ok').click();
  await expect(page.getByText('删除失败，请重试')).toBeVisible();
  expect(withE2EDb((db) => db.$client.prepare('select deleted_at from cards where id = ?').get(ids[4]!.id))).toMatchObject({ deleted_at: expect.any(String) });
  await settle(page);
  await page.getByTestId('mg-card-confirm-ok').click();
  await expect(page.getByTestId('mg-card-confirm')).toHaveCount(0);
  await expect(page.getByTestId('fx-said')).toHaveAttribute('data-state', 'deleted');
  await expect(page.getByTestId('fx-said')).toHaveText('已删除');
  await expect(row(ids[4]!.id)).toHaveCount(0);
});

test('B-FX-29 editing still saves a card returned elsewhere as saved and a deleted card shows card.save.gone then leaves gone', async ({ page }) => {
  const picked = withE2EDb((db) => {
    const queue = getReviewQueue(new Date(), db).queue;
    const cards = queue.slice(0, 3);
    cards.forEach((card, index) => {
      db.$client.prepare('update cards set marked_at = ? where id = ?').run(`2026-12-28T12:0${index}:00.000Z`, card.id);
    });
    return cards;
  });
  const [first, second] = picked as [typeof picked[number], typeof picked[number], typeof picked[number]];
  await page.goto('/review/marked');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '3');
  await settle(page);
  const row = (id: string) => page.locator(`[data-testid="fx-row"][data-card="${id}"]`);

  // still exists but no longer waiting: edit saves and the row leaves with saved
  await row(first.id).getByTestId('fx-row-edit').click();
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await settle(page);
  await page.getByTestId('ed-one').fill('改后的一句话');
  withE2EDb((db) => setCardMarked(first.id, null, db));
  await page.getByTestId('ed-save').click();
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  await expect(page.getByTestId('fx-said')).toHaveAttribute('data-state', 'saved');
  await expect(page.getByTestId('fx-said')).toHaveText('改好了');
  await expect(row(first.id)).toHaveCount(0);
  expect(withE2EDb((db) => db.$client.prepare('select one, marked_at from cards where id = ?').get(first.id))).toEqual({ one: '改后的一句话', marked_at: null });

  // deleted elsewhere: dialog stays with card.save.gone; cancel leaves the row with gone
  await settle(page);
  await row(second.id).getByTestId('fx-row-edit').click();
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await settle(page);
  await page.getByTestId('ed-one').fill('不该保存');
  withE2EDb((db) => softDeleteCard(second.sourceId, second.id, db));
  await page.getByTestId('ed-save').click();
  await expect(page.getByTestId('ed-save-state')).toHaveText('保存失败：这张卡已经删掉了');
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await settle(page);
  await page.getByTestId('ed-cancel').click();
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  await expect(page.getByTestId('fx-said')).toHaveAttribute('data-state', 'gone');
  await expect(page.getByTestId('fx-said')).toHaveText('这张卡已经在别处处理过了');
  await expect(row(second.id)).toHaveCount(0);
  expect(withE2EDb((db) => db.$client.prepare('select one, deleted_at from cards where id = ?').get(second.id))).toMatchObject({ one: second.one, deleted_at: expect.any(String) });
});


test('D-1 a gone row leaving the list triggers the due refresh so back history shows none', async ({ page }) => {
  const card = withE2EDb((db) => {
    const first = getReviewQueue(new Date(), db).queue[0]!;
    setCardMarked(first.id, new Date().toISOString(), db);
    return first;
  });
  await page.goto('/review/marked');
  await expect(page.getByTestId('fx-list')).toHaveAttribute('data-count', '1');
  await settle(page);
  await page.getByTestId('fx-row-edit').click();
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await settle(page);
  withE2EDb((db) => softDeleteCard(card.sourceId, card.id, db));
  await page.getByTestId('ed-save').click();
  await expect(page.getByTestId('ed-save-state')).toHaveText('保存失败：这张卡已经删掉了');
  await expect(page.getByTestId('ed-dialog')).toBeVisible();
  await settle(page);
  const refreshed = page.waitForResponse((response) =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/review/marked' &&
    response.request().headers()['rsc'] === '1', { timeout: 4000 });
  await page.getByTestId('ed-cancel').click();
  await expect(page.getByTestId('ed-dialog')).toHaveCount(0);
  await expect(page.getByTestId('fx-clear')).toHaveAttribute('data-state', 'handled');
  await refreshed;
  await page.getByTestId('sh-nav-item').filter({ hasText: '今日' }).click();
  await expect(page).toHaveURL('/');
  await page.goBack();
  await expect(page).toHaveURL('/review/marked');
  await expect(page.getByTestId('fx-clear')).toHaveAttribute('data-state', 'none');
  await expect(page.getByTestId('fx-clear-title')).toHaveText('没有等你处理的卡');
  await expect(page.getByTestId('fx-row')).toHaveCount(0);
});
