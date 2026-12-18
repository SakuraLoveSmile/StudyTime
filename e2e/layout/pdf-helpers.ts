import { expect, type Page } from '@playwright/test';
import {
  PDF_PREVIEW_FIXTURE_SOURCE_ID,
  removeStagedPdf,
  stagePdfFixture,
} from '../../scripts/pdf-fixtures';

export { PDF_PREVIEW_FIXTURE_SOURCE_ID, removeStagedPdf, stagePdfFixture };

export interface PanelSnapshot {
  state: string | null;
  page: string | null;
  status: string;
  tone: string | null;
  dotCount: number;
  loadingText: string;
  errorText: string;
  retryCount: number;
  paperPage: string | null;
  quoteCount: number;
  quoteVisible: boolean;
  pageValue: string;
  pageDisabled: boolean;
  pageInvalid: string | null;
  total: string;
  prevDisabled: boolean;
  nextDisabled: boolean;
  backVisible: boolean;
  backDisabled: boolean;
  active: string;
  layout: string | null;
  open: string | null;
}

export async function gotoFixture(page: Page, state = 'pdf-entry') {
  await page.addInitScript(() => {
    const holder = globalThis as unknown as { __name?: (fn: unknown) => unknown };
    holder.__name ??= (fn) => fn;
  });
  await page.goto(`/dev/frames?state=${state}`);
  await expect(page.getByTestId('sh-app')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

export async function setSeam(page: Page, seam: Record<string, unknown> | null) {
  await page.evaluate((value) => {
    (window as unknown as { __shixiPdfTest?: unknown }).__shixiPdfTest = value;
  }, seam);
}

export async function seamLog(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const holder = window as unknown as { __shixiPdfTest?: { log?: string[] } };
    return [...(holder.__shixiPdfTest?.log ?? [])];
  });
}

export async function openAndWaitReady(page: Page, state = 'pdf-entry', pdf = 'aqs-20.pdf', pageNumber?: number, expectQuote?: boolean) {
  stagePdfFixture(pdf);
  await gotoFixture(page, state);
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, pageNumber, expectQuote);
}

export async function waitPanelReady(page: Page, pageNumber?: number, expectQuote?: boolean) {
  await expect(page.getByTestId('pd-panel')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  if (pageNumber !== undefined) {
    await expect(page.getByTestId('pd-paper')).toHaveAttribute('data-page', String(pageNumber));
  }
  if (expectQuote === true) await expect(page.getByTestId('pd-quote')).toHaveCount(1);
  if (expectQuote === false) await expect(page.getByTestId('pd-quote')).toHaveCount(0);
}

export async function snapPanel(page: Page): Promise<PanelSnapshot> {
  return page.evaluate(() => {
    const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const panel = q('pd-panel');
    const status = q('pd-status');
    const quote = q('pd-quote');
    let quoteVisible = false;
    if (quote && panel) {
      const r = quote.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      quoteVisible = r.width > 0 && r.height > 0 && r.bottom > p.top && r.top < p.bottom;
    }
    const active = document.activeElement as HTMLElement | null;
    const app = q('sh-app');
    return {
      state: panel?.getAttribute('data-state') ?? null,
      page: panel?.getAttribute('data-page') ?? null,
      status: (status?.innerText ?? '').trim(),
      tone: status?.getAttribute('data-tone') ?? null,
      dotCount: status ? status.querySelectorAll('span').length : 0,
      loadingText: (q('pd-loading')?.innerText ?? '').replace(/\s+/g, ' ').trim(),
      errorText: (q('pd-error')?.innerText ?? '').replace(/\s+/g, ' ').trim(),
      retryCount: panel ? panel.querySelectorAll('[data-testid="pd-retry"]').length : 0,
      paperPage: q('pd-paper')?.getAttribute('data-page') ?? null,
      quoteCount: panel ? panel.querySelectorAll('[data-testid="pd-quote"]').length : 0,
      quoteVisible,
      pageValue: (q('pd-page') as HTMLInputElement | null)?.value ?? '',
      pageDisabled: (q('pd-page') as HTMLInputElement | null)?.disabled ?? false,
      pageInvalid: q('pd-page')?.getAttribute('aria-invalid') ?? null,
      total: (q('pd-total')?.textContent ?? '').trim(),
      prevDisabled: (q('pd-prev') as HTMLButtonElement | null)?.disabled ?? false,
      nextDisabled: (q('pd-next') as HTMLButtonElement | null)?.disabled ?? false,
      backVisible: !!q('pd-back'),
      backDisabled: (q('pd-back') as HTMLButtonElement | null)?.disabled ?? false,
      active: active?.getAttribute('data-testid') || active?.tagName || '',
      layout: app?.getAttribute('data-pdf-layout') ?? null,
      open: app?.getAttribute('data-pdf-open') ?? null,
    };
  });
}

export async function rectOf(page: Page, testId: string) {
  return page.getByTestId(testId).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  });
}

export async function scrollPhoneEntryIntoPlace(page: Page) {
  await page.evaluate(() => {
    const link = document.querySelector<HTMLElement>('[data-testid="ls-orig-link"]');
    if (!link) return;
    const r = link.getBoundingClientRect();
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const next = Math.max(0, Math.min(max, window.scrollY + r.bottom - (window.innerHeight - 33)));
    window.scrollTo(0, next);
  });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

export async function waitPanelState(page: Page, state: string, pageNumber?: number, timeout = 20_000) {
  await page.waitForFunction(({ expectedState, expectedPage }) => {
    const panel = document.querySelector('[data-testid="pd-panel"]');
    return panel?.getAttribute('data-state') === expectedState
      && (expectedPage === null || panel?.getAttribute('data-page') === expectedPage);
  }, { expectedState: state, expectedPage: pageNumber === undefined ? null : String(pageNumber) }, { timeout });
}
