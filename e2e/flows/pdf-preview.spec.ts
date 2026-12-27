import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { expect, test, type Request, type Response } from '@playwright/test';
import { sources } from '../../src/lib/db/schema';
import { stagePdfFixture, removeStagedPdf } from '../../scripts/pdf-fixtures';
import { acquireSeedLock, releaseSeedLock, seedE2E, withE2EDb } from './seed';

test.setTimeout(120_000);

test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

function pdfSource() {
  return withE2EDb((db) => db.select().from(sources).where(eq(sources.title, '深入理解 JVM 第 3 章.pdf')).get()!);
}

function webSource() {
  return withE2EDb((db) => db.select().from(sources).where(eq(sources.kind, 'web')).get()!);
}

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) out.push(...listFiles(path));
    else out.push(path);
  }
  return out;
}

test('B-08 clean production build uses local PDF.js worker/assets with outbound blocked, only same-origin file route, no seam/telemetry/storage', async ({ page, context }) => {
  const source = pdfSource();
  const web = webSource();
  stagePdfFixture('aqs-20-builtin.pdf', source.id);
  const external: string[] = [];
  const requests: { url: string; method: string; status: number | null }[] = [];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('requestfailed', (request) => {
    const url = request.url();
    if (!url.startsWith('http://127.0.0.1:') && !url.startsWith('http://localhost:')) external.push(url);
  });
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.protocol === 'data:' || url.protocol === 'blob:') {
      await route.continue();
    } else {
      external.push(url.href);
      await route.abort();
    }
  });
  page.on('response', (response: Response) => {
    requests.push({ url: response.url(), method: response.request().method(), status: response.status() });
  });
  page.on('request', (request: Request) => {
    if (!requests.some((item) => item.url === request.url())) {
      // response listener records most; failed ones are caught by requestfailed
    }
  });

  // the production client bundle must not contain the dev/test seam
  const staticDir = join(process.cwd(), '.next', 'static');
  const chunks = listFiles(staticDir).filter((file) => file.endsWith('.js'));
  expect(chunks.length).toBeGreaterThan(0);
  for (const file of chunks) {
    expect(readFileSync(file, 'utf8'), `seam leaked in ${file}`).not.toContain('__shixiPdfTest');
  }

  try {
    await page.goto(`/lesson/${source.id}`);
    await expect(page.getByTestId('ls-title')).toHaveText('深入理解 JVM 第 3 章.pdf');
    const card = page.getByTestId('ls-card').first();
    await card.getByTestId('ls-card-head').click();
    await card.getByTestId('ls-srcbtn').click();
    const trigger = card.getByTestId('ls-orig-link');
    await expect(trigger).toHaveText('预览 PDF 第 3 页');
    expect(await trigger.evaluate((el) => el.tagName)).toBe('BUTTON');
    const urlBefore = page.url();
    // The seam is dev/test-only: setting the global in production changes nothing.
    await page.evaluate(() => {
      (window as unknown as { __shixiPdfTest?: unknown }).__shixiPdfTest = { failPages: { '3': 1 }, failOpen: 5, log: [] };
    });
    await trigger.click();
    await expect(page.getByTestId('pd-panel')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
    await expect(page.getByTestId('pd-paper')).toHaveAttribute('data-page', '3');
    await expect(page.getByTestId('pd-quote')).toHaveCount(1);
    await expect(page.getByTestId('pd-status')).toHaveText('已定位引用 · 第 3 页');
    await expect(page.getByTestId('pd-total')).toHaveText('/ 20');
    expect(page.url()).toBe(urlBefore);
    expect(page.context().pages()).toHaveLength(1);

    // no remote links, embeds or stored state; no private text telemetry
    const safety = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="pd-panel"]')!;
      const storageKeys = { local: localStorage.length, session: sessionStorage.length };
      const embedded = panel.querySelectorAll('a, iframe, embed, object, script').length;
      const quote = document.querySelector('[data-testid="pd-quote"]')!;
      const qr = quote.getBoundingClientRect();
      const viewport = document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!;
      const vr = viewport.getBoundingClientRect();
      return {
        storageKeys,
        embedded,
        quoteVisible: qr.width > 0 && qr.height > 0 && qr.top >= vr.top && qr.bottom <= vr.bottom,
      };
    });
    expect(safety.storageKeys).toEqual({ local: 0, session: 0 });
    expect(safety.embedded).toBe(0);
    expect(safety.quoteVisible).toBe(true);

    const sameOrigin = requests.filter((item) => !item.url.startsWith('data:') && !item.url.startsWith('blob:'));
    for (const item of sameOrigin) expect(new URL(item.url).hostname).toBe('127.0.0.1');
    const worker = sameOrigin.find((item) => item.url.endsWith('/pdfjs/pdf.worker.min.mjs'));
    expect(worker).toBeTruthy();
    expect(worker!.status).toBe(200);
    const cmap = sameOrigin.find((item) => item.url.includes('/pdfjs/cmaps/'));
    expect(cmap, 'built-in CJK fixture should fetch local CMaps').toBeTruthy();
    expect(cmap!.status).toBe(200);
    const fileRequests = sameOrigin.filter((item) => new URL(item.url).pathname.startsWith('/files/'));
    expect(fileRequests.map((item) => new URL(item.url).pathname)).toEqual([`/files/${source.id}.pdf`]);
    expect(fileRequests.every((item) => item.status === 200)).toBe(true);
    expect(sameOrigin.filter((item) => new URL(item.url).pathname.startsWith('/api/'))).toHaveLength(0);
    expect(external).toEqual([]);
    expect(errors).toEqual([]);

    // Escape closes and returns focus to the in-place trigger
    await page.getByTestId('pd-close').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pd-panel')).toHaveCount(0);
    await expect(trigger).toBeFocused();

    // existing file route semantics unchanged
    const missing = await page.request.get('/files/not-a-uuid.pdf');
    expect(missing.status()).toBe(404);
    const file = await page.request.get(`/files/${source.id}.pdf`);
    expect(file.status()).toBe(200);
    expect(file.headers()['content-type']).toContain('application/pdf');

    // existing web source still opens its original webpage link (no PDF preview action)
    await page.goto(`/lesson/${web.id}`);
    const webCard = page.getByTestId('ls-card').first();
    await webCard.getByTestId('ls-card-head').click();
    await webCard.getByTestId('ls-srcbtn').click();
    const webLink = webCard.getByTestId('ls-orig-link');
    expect(await webLink.evaluate((el) => el.tagName)).toBe('A');
    await expect(webLink).toHaveAttribute('href', /#:~:text=/);
    await expect(webLink).toHaveAttribute('target', '_blank');
    await expect(page.locator('[data-testid^="pd-"]')).toHaveCount(0);
  } finally {
    removeStagedPdf(source.id);
  }
});

test('B-08 production seeded PDF opens in-course from the real lesson route and closes back to the same card', async ({ page }) => {
  const source = pdfSource();
  stagePdfFixture('aqs-20.pdf', source.id);
  try {
    await page.goto(`/library`);
    await page.locator('[data-testid="lb-row"]').filter({ hasText: '深入理解 JVM 第 3 章.pdf' }).click();
    await expect(page.getByTestId('ls-title')).toHaveText('深入理解 JVM 第 3 章.pdf');
    expect(await page.getByTestId('sh-app').getAttribute('data-pdf-layout')).toBe('side');
    expect(await page.getByTestId('sh-app').getAttribute('data-pdf-open')).toBe('false');
    const card = page.locator('[data-testid="ls-card"]').first();
    await card.getByTestId('ls-card-head').click();
    await card.getByTestId('ls-srcbtn').click();
    const cardId = await card.getAttribute('data-card');
    const trigger = card.getByTestId('ls-orig-link');
    await trigger.click();
    await expect(page.getByTestId('pd-quote')).toHaveCount(1);
    await expect(page.getByTestId('pd-panel')).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('pd-panel')).toHaveAttribute('data-page', '3');
    await page.getByTestId('pd-close').click();
    await expect(page.getByTestId('pd-panel')).toHaveCount(0);
    await expect(trigger).toBeFocused();
    const cardEl = page.locator(`[data-testid="ls-card"][data-card="${cardId}"]`);
    await expect(cardEl).toHaveAttribute('data-open', 'true');
    await expect(page.getByTestId('sh-app')).toHaveAttribute('data-pdf-open', 'false');
  } finally {
    removeStagedPdf(source.id);
  }
});

test('B-06 switching course during a pending production load disposes without stale paint or announcement', async ({ page }) => {
  const source = pdfSource();
  stagePdfFixture('aqs-20.pdf', source.id);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const held: { release: (() => void) | null } = { release: null };
  await page.route('**/files/*.pdf', async (route) => {
    await new Promise<void>((resolve) => { held.release = resolve; });
    await route.continue().catch(() => {});
  });
  try {
    await page.goto(`/lesson/${source.id}`);
    const card = page.getByTestId('ls-card').first();
    await card.getByTestId('ls-card-head').click();
    await card.getByTestId('ls-srcbtn').click();
    await card.getByTestId('ls-orig-link').click();
    await expect(page.getByTestId('pd-panel')).toHaveAttribute('data-state', 'loading');
    await expect(page.getByTestId('pd-loading')).toContainText('正在打开 PDF…');
    await page.locator('[data-testid="sh-nav-item"][data-target="today"]').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('sh-app')).toHaveAttribute('data-screen', 'today');
    await expect(page.getByTestId('pd-panel')).toHaveCount(0);
    // release the delayed response: stale result can never reopen, paint or announce
    held.release?.();
    await page.waitForTimeout(900);
    await expect(page.getByTestId('pd-panel')).toHaveCount(0);
    await expect(page.getByTestId('pd-error')).toHaveCount(0);
    expect(await page.evaluate(() => document.querySelector('[data-testid="sh-app"]')?.getAttribute('data-pdf-open'))).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    await page.unroute('**/files/*.pdf');
    removeStagedPdf(source.id);
  }
});
