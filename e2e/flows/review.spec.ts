import { expect, test, type Page } from '@playwright/test';
import { acquireSeedLock, releaseSeedLock, seedE2E, withE2EDb } from './seed';
import { getReviewQueue } from '../../src/lib/view/live';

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

test('B-19 persists a rating, resumes the same round, and refreshes the badge', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('td-start').click();
  await expect(page).toHaveURL('/review');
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

  const nextQuestion = await page.getByTestId('rv-q').innerText();
  expect(nextQuestion).not.toBe(question);

  await page.reload();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
  await expect(page.getByTestId('rv-q')).toHaveText(nextQuestion);
  await expect(page.getByTestId('rv-input')).toHaveValue('');

  // Close the page but keep the same browser profile.
  const reopened = await page.context().newPage();
  try {
    await page.close();
    await reopened.goto('/review');
    await expect(reopened.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
    await expect(reopened.getByTestId('rv-q')).toHaveText(nextQuestion);
    await reopened.goto('/');
    await expect(reopened.getByTestId('sh-nav-badge')).toHaveText('22');
  } finally {
    await reopened.close();
  }
});

test('B-21a resumes a committed rating even if its response is lost', async ({ page, browser }) => {
  await page.goto('/review');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
  const firstQuestion = await page.getByTestId('rv-q').innerText();
  const reviewCount = () => withE2EDb((db) => (
    db.$client.prepare('select count(*) as n from reviews where card_id = (select id from cards where q = ?)')
      .get(firstQuestion) as { n: number }
  ).n);
  const before = reviewCount();

  // Let the actual server action complete, but do not deliver its result to the browser.
  const committed = Promise.withResolvers<number>();
  await page.route('**/review', async (route) => {
    if (route.request().method() !== 'POST' || !route.request().headers()['next-action']
        || !route.request().postData()?.includes('"cardId"')) {
      await route.continue();
      return;
    }
    try {
      const response = await route.fetch();
      await route.abort('connectionreset');
      committed.resolve(response.status());
    } catch (error) {
      committed.reject(error);
      await route.abort();
    }
  });
  await revealAndRate(page, '3');
  expect(await committed.promise).toBe(200);
  expect(reviewCount()).toBe(before + 1);

  const url = page.url();
  const browserState = await page.context().storageState();
  await page.close();
  const sameProfile = await browser.newContext({ storageState: browserState });
  const otherProfile = await browser.newContext();
  try {
    const reopened = await sameProfile.newPage();
    await reopened.goto(url);
    await expect(reopened.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
    await expect(reopened.getByTestId('rv-q')).not.toHaveText(firstQuestion);
    expect(reviewCount()).toBe(before + 1);

    const other = await otherProfile.newPage();
    await other.goto(url);
    await expect(other.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 22 张');
    await expect(other.getByTestId('rv-q')).not.toHaveText(firstQuestion);
  } finally {
    await sameProfile.close();
    await otherProfile.close();
  }
});

test('B-21a a stale same-browser tab cannot score the same step twice', async ({ page }) => {
  await page.goto('/review');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
  const firstQuestion = await page.getByTestId('rv-q').innerText();
  const count = () => withE2EDb((db) => (
    db.$client.prepare('select count(*) as n from reviews where card_id = (select id from cards where q = ?)')
      .get(firstQuestion) as { n: number }
  ).n);
  const before = count();
  const stale = await page.context().newPage();
  try {
    await stale.setViewportSize({ width: 390, height: 844 });
    await stale.goto('/review');
    await expect(stale.getByTestId('rv-q')).toHaveText(firstQuestion);
    await revealAndRate(page, '3');
    await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');

    await revealAndRate(stale, '3');
    await expect(stale.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
    await expect(stale.getByTestId('rv-q')).toHaveText(await page.getByTestId('rv-q').innerText());
    expect(count()).toBe(before + 1);
  } finally {
    await stale.close();
  }
});

test('B-21a a later paused card cannot invalidate scoring the current card', async ({ page }) => {
  await page.goto('/review');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
  const [first, paused, afterPause] = withE2EDb((db) => getReviewQueue(new Date(), db).queue);
  await expect(page.getByTestId('rv-q')).toHaveText(first.q);
  await page.getByTestId('rv-input').fill('保留到当前评分成功');
  await page.getByTestId('rv-reveal').click();
  await expect(page.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');

  const before = withE2EDb((db) => {
    db.$client.prepare('update cards set paused_at = ? where id = ?').run(new Date().toISOString(), paused.id);
    return (db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(first.id) as { n: number }).n;
  });
  const reopened = await page.context().newPage();
  try {
    await reopened.goto('/review');
    await expect(reopened.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 22 张');
    await expect(reopened.getByTestId('rv-q')).toHaveText(first.q);

    await page.locator('[data-testid="rv-rate"][data-rating="3"]').click();
    await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 22 张');
    await expect(page.getByTestId('rv-q')).toHaveText(afterPause.q);
    const count = withE2EDb((db) => (
      db.$client.prepare('select count(*) as n from reviews where card_id = ?').get(first.id) as { n: number }
    ).n);
    expect(count).toBe(before + 1);
  } finally {
    await reopened.close();
  }
});

test('B-21a browser history returns to the server-confirmed position without a prior answer draft', async ({ page }) => {
  await page.goto('/review');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
  await page.getByTestId('rv-input').fill('离开时未提交的答案');
  await page.getByTestId('rv-reveal').click();
  await expect(page.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');
  await page.locator('[data-testid="sh-nav-item"][data-target="today"]').click();
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
  await expect(page.getByTestId('rv-input')).toHaveValue('');
  await expect(page.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'false');
  await page.locator('[data-testid="sh-nav-item"][data-target="today"]').click();
  await expect(page).toHaveURL(/\/$/);

  const other = await page.context().newPage();
  try {
    await other.goto('/review');
    await revealAndRate(other, '3');
    await expect(other.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
    const current = await other.getByTestId('rv-q').innerText();

    await page.goBack();
    await expect(page).toHaveURL('/review');
    await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
    await expect(page.getByTestId('rv-q')).toHaveText(current);
    await page.goForward();
    await expect(page).toHaveURL(/\/$/);
    await page.goBack();
    await expect(page.getByTestId('rv-q')).toHaveText(current);
    await page.reload();
    await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
  } finally {
    await other.close();
  }
});

async function holdBrowserIdentityReply(page: Page, matches: (method: string, data: string | null) => boolean = (method) => ['GET', 'POST'].includes(method)) {
  const prepared = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const fulfilled = Promise.withResolvers<void>();
  let delayed = false;
  await page.route('**/review', async (route) => {
    const req = route.request();
    if (delayed || !matches(req.method(), req.postData())) return route.continue();

    // An unshared HTTP client captures the actual reply without applying its cookie
    // to Chromium before that reply is deliberately released.
    const headers = await req.allHeaders();
    delete headers['accept-encoding'];
    delete headers['content-length'];
    const reply = await fetch(req.url(), {
      method: req.method(), headers,
      body: req.method() === 'POST' ? (req.postData() ?? undefined) : undefined,
      redirect: 'manual',
    });
    const responseHeaders = Object.fromEntries(reply.headers.entries());
    delete responseHeaders['content-encoding'];
    delete responseHeaders['content-length'];
    const body = Buffer.from(await reply.arrayBuffer());
    const establishesIdentity = reply.headers.get('set-cookie')?.includes('shixi-review-browser=');
    if (establishesIdentity) {
      delayed = true;
      prepared.resolve();
      await release.promise;
    }
    await route.fulfill({ status: reply.status, headers: responseHeaders, body });
    if (establishesIdentity) fulfilled.resolve();
  });
  return { prepared, release, fulfilled };
}

test('B-21a simultaneous first tabs cannot replace the browser session', async ({ page, baseURL }) => {
  test.setTimeout(45_000);
  // Force the IndexedDB-only path so we can inspect genuinely unordered replies;
  // on browsers with Web Locks the handshake is additionally serialized.
  await page.context().addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  });
  const url = new URL('/review', baseURL).href;
  const slow = await page.context().newPage();
  const { prepared, release, fulfilled } = await holdBrowserIdentityReply(slow);
  const navigation = slow.goto(url, { waitUntil: 'domcontentloaded' });
  try {
    await prepared.promise;
    await page.goto(url);
    await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
    const first = await page.getByTestId('rv-q').innerText();
    const browserId = async () => (await page.context().cookies(url))
      .find((item) => item.name === 'shixi-review-browser')?.value;
    await expect.poll(browserId).not.toBeUndefined();
    const identity = await browserId();
    const scoreCount = () => withE2EDb((db) => (
      db.$client.prepare('select count(*) as n from reviews where card_id = (select id from cards where q = ?)')
        .get(first) as { n: number }
    ).n);
    const before = scoreCount();

    await revealAndRate(page, '3');
    await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
    const next = await page.getByTestId('rv-q').innerText();
    release.resolve();
    await fulfilled.promise;
    await navigation;
    await expect(slow.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
    await expect(slow.getByTestId('rv-q')).toHaveText(next);

    await page.reload();
    await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
    await expect(page.getByTestId('rv-q')).toHaveText(next);
    expect(await browserId()).toBe(identity);
    expect(scoreCount()).toBe(before + 1);
  } finally {
    release.resolve();
    await navigation.catch(() => {});
    await slow.close();
  }
});

test('B-21a normal and fallback browser bootstrap share an exclusive lock', async ({ page }) => {
  test.setTimeout(45_000);
  const fallback = await page.context().newPage();
  await fallback.addInitScript(() => {
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });
  });
  const { prepared, release, fulfilled } = await holdBrowserIdentityReply(fallback,
    (method, data) => method === 'POST' && data === '[null]');
  const navigation = fallback.goto('/review');
  try {
    await prepared.promise;
    await page.goto('/review');
    // While the fallback response is held, the normal IndexedDB path must queue
    // behind the same origin lock, not initialize another server identity.
    await expect.poll(() => page.evaluate(async () => (
      (await navigator.locks.query()).pending?.some(lock => lock.name === 'shixi-review-browser-bootstrap')
    ))).toBe(true);
    release.resolve();
    await fulfilled.promise;
    await navigation;

    const url = page.url();
    const cookie = () => page.context().cookies(url);
    await expect.poll(async () => (await cookie()).some(x => x.name === 'shixi-review-browser')).toBe(true);
    const first = await page.getByTestId('rv-q').innerText();
    await revealAndRate(page, '3');
    await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
    await fallback.reload();
    await expect(fallback.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
    await expect(fallback.getByTestId('rv-q')).not.toHaveText(first);
  } finally {
    release.resolve();
    await navigation.catch(() => {});
    await fallback.close();
  }
});

test('B-20/B-21 rates a card 1 again at the end and shows done statistics', async ({ page }) => {
  await page.goto('/review');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
  const firstQuestion = await page.getByTestId('rv-q').innerText();

  await revealAndRate(page, '1');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 24 张');
  await page.reload();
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

test('B-20 an empty queue needs no browser storage and keeps the existing empty state', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      get: () => {
        document.documentElement.dataset.reviewStorageTouched = 'yes';
        throw new Error('IndexedDB disabled for this browser test');
      },
    });
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  });
  withE2EDb((db) => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    db.$client.prepare('update cards set state = 2, stability = 30, due = ? where status = ?')
      .run(tomorrow.toISOString(), 'adopted');
  });
  const reconcile = page.waitForResponse(response => response.url().endsWith('/review')
    && response.request().method() === 'POST' && response.request().postData() === '[]');
  await page.goto('/review');
  await (await reconcile).finished();
  await expect(page.getByTestId('rv-empty')).toBeVisible();
  await expect(page.getByTestId('rv-empty-body')).toContainText('下一批 80 张明天到期。');
  await expect(page.getByText('恢复失败，请重试')).toHaveCount(0);
  await expect(page.locator('html[data-review-storage-touched]')).toHaveCount(0);
  await expect(page.getByTestId('rv-prog')).toHaveCount(0);
  await expect(page.getByTestId('rv-keys')).toHaveCount(0);
  await expect(page.getByTestId('rv-empty-import')).toHaveAttribute('href', '/import');
  await expect(page.getByTestId('rv-empty-home')).toHaveAttribute('href', '/');
});
test('B-FU-07 rating is sent while followup generation is still pending', async ({ page }) => {
  await page.goto('/review');
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 1 / 23 张');
  const firstQuestion = await page.getByTestId('rv-q').innerText();
  const sourceId = withE2EDb((db) => (
    db.$client.prepare('select source_id as id from cards where q = ?').get(firstQuestion) as { id: string }
  ).id);
  const sourceText = 'Redis 持久化有两种方式。开启混合持久化后，AOF 重写时会先把当前数据以 RDB 格式写入文件开头。';
  withE2EDb((db) => {
    db.$client.prepare('insert or replace into source_texts (source_id, text, chars) values (?, ?, ?)')
      .run(sourceId, sourceText, sourceText.length);
    db.$client.prepare('insert into source_sections (id, source_id, idx, title, start, end, page_start, page_end) values (?, ?, 1, ?, 0, ?, null, null)')
      .run('fu-section-1', sourceId, 'Redis 持久化', sourceText.length);
  });
  await page.getByTestId('rv-reveal').click();
  const chip = page.getByTestId('an-fu-chip').first();
  await expect(chip).toBeVisible();
  let followupResponded = false;
  let held = false;
  const release = Promise.withResolvers<void>();
  page.on('response', (response) => {
    if (response.url().endsWith('/api/followups')) followupResponded = true;
  });
  await page.route('**/api/followups', async (route) => {
    held = true;
    const upstream = await route.fetch();
    await release.promise;
    await route.fulfill({ response: upstream });
  });
  const followupResponse = page.waitForResponse((response) => response.url().endsWith('/api/followups'));
  const ratingRequest = page.waitForRequest((request) => request.method() === 'POST' &&
    request.url().endsWith('/review') && request.headers()['next-action'] !== undefined);
  await chip.click();
  await expect.poll(() => held).toBe(true);
  await expect(chip).toHaveAttribute('data-state', 'generating');
  await page.locator('[data-testid="rv-rate"][data-rating="3"]').click();
  await ratingRequest;
  expect(followupResponded).toBe(false);
  await expect(page.getByTestId('rv-prog-text')).toHaveText('今日一练 · 第 2 / 23 张');
  release.resolve();
  const answered = await followupResponse;
  expect(answered.status()).toBe(200);
  expect(await answered.json()).toEqual({ state: 'added' });
  const pendingFollowups = () => withE2EDb((db) => (
    db.$client.prepare("select count(*) as n from cards where followup_key is not null and status = 'pending'").get() as { n: number }
  ).n);
  await expect.poll(pendingFollowups).toBe(1);
});
