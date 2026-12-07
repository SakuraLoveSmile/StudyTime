import { expect, test, type Page } from '@playwright/test';
import { acquireSeedLock, releaseSeedLock, seedE2E, withE2EDb } from './seed';

test.setTimeout(180_000);

test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

async function revealAndRate(page: Page, rating: '1' | '2' | '3' | '4'): Promise<void> {
  await page.getByTestId('rv-reveal').click();
  await expect(page.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');
  await expect(page.getByTestId('rv-rate')).toHaveCount(4);
  await page.locator(`[data-testid="rv-rate"][data-rating="${rating}"]`).click();
}

test('B-19 persists a rating, keeps the typed answer local and refreshes the badge', async ({ page }) => {
  await page.goto('/review');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
  const question = await page.getByTestId('rv-q').innerText();

  const requests: string[] = [];
  page.on('request', (request) => requests.push(`${request.url()}\n${request.postData() ?? ''}`));

  const typed = 'my private answer 42';
  await page.getByTestId('rv-input').fill(typed);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Space');
  await expect(page.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');
  await expect(page.getByTestId('rv-mine-text')).toHaveText(typed);

  await page.locator('[data-testid="rv-rate"][data-rating="3"]').click();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
  expect(requests.join('\n')).not.toContain(typed);

  const stored = withE2EDb((db) => {
    const card = db.$client.prepare('select id from cards where q = ?').get(question) as { id: string };
    const log = db.$client.prepare('select rating from reviews where card_id = ? order by rowid desc limit 1')
      .get(card.id) as { rating: number };
    const after = db.$client.prepare('select due, reps from cards where id = ?').get(card.id) as { due: string; reps: number };
    return { rating: log.rating, due: after.due, reps: after.reps };
  });
  expect(stored.rating).toBe(3);
  expect(new Date(stored.due).getTime()).toBeGreaterThan(Date.now());
  expect(stored.reps).toBeGreaterThan(0);

  await page.reload();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 22 张');

  await page.goto('/');
  await expect(page.getByTestId('sh-nav-badge')).toHaveText('22');
});

test('B-20/B-21 rates a card 1 again at the end and shows done statistics', async ({ page }) => {
  await page.goto('/review');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
  const firstQuestion = await page.getByTestId('rv-q').innerText();

  await revealAndRate(page, '1');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 24 张');

  for (let index = 2; index <= 24; index += 1) {
    if (index === 24) await expect(page.getByTestId('rv-q')).toHaveText(firstQuestion);
    await revealAndRate(page, '3');
    if (index < 24) {
      await expect(page.getByTestId('rv-prog-text')).toHaveText(`今日一练 · 第 ${index + 1} / 24 张`);
    }
  }

  await expect(page.getByTestId('rv-done')).toBeVisible();
  const numbers = await page.getByTestId('rv-done-num').allTextContents();
  expect(numbers[0]).toBe('23');
  expect(numbers[1]).toBe('22');
  await expect(page.getByTestId('rv-done-home')).toHaveAttribute('href', '/');
});

test('B-20 an empty queue shows the empty card with tomorrow count and both actions', async ({ page }) => {
  withE2EDb((db) => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    db.$client.prepare('update cards set state = 2, stability = 30, due = ? where status = ?')
      .run(tomorrow.toISOString(), 'adopted');
  });
  await page.goto('/review');
  await expect(page.getByTestId('rv-empty')).toBeVisible();
  await expect(page.getByTestId('rv-empty-body')).toContainText('下一批 80 张明天到期。');
  await expect(page.getByTestId('rv-prog')).toHaveCount(0);
  await expect(page.getByTestId('rv-keys')).toHaveCount(0);
  await expect(page.getByTestId('rv-empty-import')).toHaveAttribute('href', '/import');
  await expect(page.getByTestId('rv-empty-home')).toHaveAttribute('href', '/');
});