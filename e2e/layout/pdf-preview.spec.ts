import { expect, test } from '@playwright/test';
import {
  gotoFixture,
  openAndWaitReady,
  rectOf,
  removeStagedPdf,
  scrollPhoneEntryIntoPlace,
  seamLog,
  setSeam,
  snapPanel,
  stagePdfFixture,
  waitPanelReady,
  waitPanelState,
} from './pdf-helpers';

test.use({ hasTouch: true });
test.setTimeout(90_000);
test.afterAll(() => { removeStagedPdf(); });

function expectedPaperAnchor(prev: { scrollTop: number; max: number }, nextMax: number) {
  const ratio = prev.max > 0 ? prev.scrollTop / prev.max : 0;
  const raw = ratio * nextMax;
  return { ratio, raw, target: Math.max(0, Math.min(nextMax, raw)) };
}

test('S-01 closed PDF entry is one in-place button; non-PDF routes keep their old source behavior', async ({ page }) => {
  stagePdfFixture('aqs-20.pdf');
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoFixture(page, 'pdf-entry');
  const app = page.getByTestId('sh-app');
  await expect(app).toHaveAttribute('data-screen', 'lesson');
  await expect(app).toHaveAttribute('data-pdf-layout', 'side');
  await expect(app).toHaveAttribute('data-pdf-open', 'false');
  await expect(page.locator('[data-testid^="pd-"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '关闭 PDF 预览' })).toHaveCount(0);
  await expect(page.getByRole('form', { name: '页码导航' })).toHaveCount(0);
  const aria = await page.locator('body').ariaSnapshot();
  expect(aria).not.toContain('PDF 预览');
  expect(aria).not.toContain('页码导航');
  const trigger = page.getByTestId('ls-orig-link');
  await expect(trigger).toHaveCount(1);
  expect(await trigger.evaluate((el) => el.tagName)).toBe('BUTTON');
  await expect(trigger).toHaveText('预览 PDF 第 3 页');
  expect(await trigger.getAttribute('href')).toBeNull();
  expect(await trigger.getAttribute('target')).toBeNull();
  expect(await trigger.getAttribute('rel')).toBeNull();
  const textRect = await rectOf(page, 'ls-orig-text');
  const linkRect = await rectOf(page, 'ls-orig-link');
  expect(linkRect.y).toBeGreaterThan(textRect.y);
  const scroll = await page.evaluate(() => {
    const html = getComputedStyle(document.documentElement).overflowY;
    const body = getComputedStyle(document.body).overflowY;
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]')!;
    const before = window.scrollY;
    window.scrollTo(0, 180);
    const after = window.scrollY;
    window.scrollTo(0, before);
    return { html, body, mainOverflow: getComputedStyle(main).overflowY, scrollable: document.documentElement.scrollHeight > window.innerHeight, after };
  });
  expect(scroll.html).not.toBe('hidden');
  expect(scroll.body).not.toBe('hidden');
  expect(scroll.mainOverflow).toBe('visible');
  expect(scroll.scrollable).toBe(true);
  expect(scroll.after).toBeGreaterThan(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/frames?state=lesson-source');
  const webApp = page.getByTestId('sh-app');
  expect(await webApp.getAttribute('data-pdf-layout')).toBeNull();
  expect(await webApp.getAttribute('data-pdf-open')).toBeNull();
  const webLink = page.getByTestId('ls-orig-link');
  expect(await webLink.evaluate((el) => el.tagName)).toBe('A');
  await expect(webLink).toHaveAttribute('target', '_blank');
  await expect(webLink).toHaveAttribute('href', /#:~:text=/);
  await expect(page.locator('[data-testid^="pd-"]')).toHaveCount(0);
});

test('S-02 hierarchy, names, control order and all seven state contents match the matrix', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);

  const order = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="pd-panel"]')!;
    const ids = [panel, ...panel.querySelectorAll('[data-testid]')].map((el) => el.getAttribute('data-testid'));
    return ids;
  });
  const required = ['pd-panel', 'pd-head', 'pd-title', 'pd-close', 'pd-toolbar', 'pd-nav', 'pd-prev', 'pd-page', 'pd-total', 'pd-next', 'pd-back', 'pd-status', 'pd-viewport', 'pd-paper', 'pd-quote'];
  const positions = required.map((id) => order.indexOf(id));
  expect(positions.every((value) => value >= 0)).toBe(true);
  for (let i = 1; i < positions.length; i += 1) expect(positions[i]).toBeGreaterThan(positions[i - 1]!);

  await expect(page.getByRole('complementary', { name: 'PDF 预览' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '深入理解 JVM 第 3 章.pdf' })).toBeVisible();
  await expect(page.getByRole('button', { name: '关闭 PDF 预览' })).toBeVisible();
  await expect(page.getByRole('form', { name: '页码导航' })).toBeVisible();
  await expect(page.getByRole('button', { name: '上一页' })).toBeVisible();
  await expect(page.getByRole('button', { name: '下一页' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '当前页码，输入后按回车跳转' })).toBeVisible();
  await expect(page.getByRole('button', { name: '回到引用' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('已定位引用 · 第 3 页');
  await expect(page.getByLabel('PDF 页面')).toHaveAttribute('tabindex', '0');
  await expect(page.getByTestId('pd-paper')).toHaveAttribute('aria-label', 'PDF 第 3 页');
  expect(await page.locator('[data-testid="pd-panel"] [tabindex="0"]').count()).toBe(1);
  const controls = await page.evaluate(() => [...document.querySelectorAll('[data-testid="pd-panel"] button, [data-testid="pd-panel"] input, [data-testid="pd-panel"] a')]
    .map((el) => el.getAttribute('data-testid')));
  expect(controls).toEqual(['pd-close', 'pd-prev', 'pd-page', 'pd-next', 'pd-back']);
  const quoted = await snapPanel(page);
  expect(quoted).toMatchObject({
    state: 'ready', page: '3', status: '已定位引用 · 第 3 页', tone: 'found', dotCount: 1,
    pageValue: '3', total: '/ 20', prevDisabled: false, nextDisabled: false, backVisible: true, active: 'pd-close',
  });

  // other page via Next
  await page.getByTestId('pd-next').click();
  await waitPanelReady(page, 4, false);
  const other = await snapPanel(page);
  expect(other).toMatchObject({
    state: 'ready', page: '4', status: '第 4 页 · 引用位于第 3 页', tone: '', dotCount: 0,
    pageValue: '4', total: '/ 20', backVisible: true, prevDisabled: false, nextDisabled: false,
  });

  // editerror keeps the valid page and mark; status + red dot
  await page.getByTestId('pd-back').click();
  await waitPanelReady(page, 3, true);
  const input = page.getByTestId('pd-page');
  await input.fill('21');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  const editError = await snapPanel(page);
  expect(editError).toMatchObject({
    state: 'ready', page: '3', status: '请输入 1–20 之间的页码，仍停在第 3 页。', tone: 'invalid', dotCount: 1,
    pageValue: '21', pageInvalid: 'true', quoteCount: 1, paperPage: '3', prevDisabled: false, nextDisabled: false, backVisible: true,
  });
  expect(await page.evaluate(() => {
    const el = document.querySelector('[data-testid="pd-page"]') as HTMLInputElement;
    return { start: el.selectionStart, end: el.selectionEnd };
  })).toEqual({ start: 0, end: 2 });

  // noquote
  stagePdfFixture('aqs-20-noquote.pdf');
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, false);
  const noquote = await snapPanel(page);
  expect(noquote).toMatchObject({
    state: 'ready', page: '3', status: '已打开第 3 页，未能准确定位原句', tone: '', dotCount: 0,
    pageValue: '3', total: '/ 20', backVisible: true, quoteCount: 0,
  });

  // loading with held request: busy disabled controls, no denominator, no stale paper
  const gate: { release: (() => void) | null } = { release: null };
  await page.route('**/files/*.pdf', async (route) => {
    await new Promise<void>((resolve) => { gate.release = resolve; });
    await route.abort().catch(() => {});
  });
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelState(page, 'loading', 3);
  const loading = await snapPanel(page);
  expect(loading).toMatchObject({
    state: 'loading', page: '3', status: '打开后将定位引用', tone: '', dotCount: 0,
    loadingText: '正在打开 PDF… 打开后会跳到引用所在页。', paperPage: null, quoteCount: 0,
    pageValue: '', pageDisabled: true, total: '', prevDisabled: true, nextDisabled: true, backVisible: false, retryCount: 0,
  });
  await expect(page.getByTestId('pd-page')).toHaveAttribute('placeholder', '—');
  await expect(page.getByTestId('pd-panel')).toHaveAttribute('aria-busy', 'true');
  await page.getByTestId('pd-close').click();
  gate.release?.();
  await page.unroute('**/files/*.pdf');

  // error with 404: disabled controls, no denominator, exactly one retry, no dot
  await page.route('**/files/*.pdf', (route) => route.fulfill({ status: 404, body: 'missing' }));
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelState(page, 'error', 3);
  const error = await snapPanel(page);
  expect(error).toMatchObject({
    state: 'error', page: '3', status: '页面尚未加载', tone: 'invalid', dotCount: 0,
    errorText: 'PDF 暂时打不开 可以重试，或返回课程继续学习。 重试', paperPage: null, quoteCount: 0,
    pageValue: '', pageDisabled: true, total: '', prevDisabled: true, nextDisabled: true, backVisible: false, retryCount: 1,
  });
  await expect(page.getByTestId('pd-panel')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('button', { name: '重试' })).toHaveCount(1);
  await page.getByTestId('pd-close').click();
});

test('S-03 layout metrics, themes, breakpoints, 320/125%, 300/300 and long strings', async ({ page }) => {
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      stagePdfFixture('aqs-20.pdf');
      await gotoFixture(page, 'pdf-entry');
      await page.getByTestId('ls-orig-link').click();
      await waitPanelReady(page, 3, true);
      const appRect = await rectOf(page, 'sh-app');
      expect(Math.round(appRect.w)).toBe(width);
      const panel = await page.getByTestId('pd-panel').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, left: r.left };
      });
      if (width === 390) {
        expect(Math.round(panel.w)).toBe(390);
        expect(Math.round(panel.x)).toBe(0);
      }
      if (width === 1280) {
        const side = await rectOf(page, 'sh-side');
        const main = await rectOf(page, 'sh-main');
        expect(side.w).toBe(184);
        expect(main.x).toBe(184);
        expect(Math.abs(main.w - 597)).toBeLessThanOrEqual(1);
        expect(Math.abs(panel.w - 499)).toBeLessThanOrEqual(1);
        expect(Math.round(panel.x)).toBe(184 + Math.round(main.w));
      } else {
        expect((await rectOf(page, 'sh-side')).h).toBe(54);
        await expect(page.getByTestId('pd-panel')).toHaveAttribute('role', 'dialog');
        await expect(page.getByTestId('pd-panel')).toHaveAttribute('aria-modal', 'true');
      }
      const chrome = await page.evaluate(() => {
        const r = (id: string) => {
          const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
          const b = el.getBoundingClientRect();
          return { w: Math.round(b.width), h: Math.round(b.height), x: Math.round(b.x), y: Math.round(b.y), right: b.right, left: b.left };
        };
        const panelEl = document.querySelector<HTMLElement>('[data-testid="pd-panel"]')!;
        const panelRect = panelEl.getBoundingClientRect();
        const inner = [...panelEl.querySelectorAll<HTMLElement>('[data-testid]')].map((el) => {
          const b = el.getBoundingClientRect();
          return { id: el.dataset.testid, left: b.left, right: b.right };
        });
        const head = document.querySelector<HTMLElement>('[data-testid="pd-head"]')!;
        const status = document.querySelector<HTMLElement>('[data-testid="pd-status"]')!;
        const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]')!;
        const canvas = paper.querySelector('canvas')!;
        const band = document.querySelector<HTMLElement>('[data-testid="pd-quote"] span');
        const ctx = canvas.getContext('2d')!;
        const pixel = ctx.getImageData(3, 3, 1, 1).data;
        return {
          headH: Math.round(head.getBoundingClientRect().height),
          headPadding: getComputedStyle(head).paddingLeft,
          statusMinH: getComputedStyle(status).minHeight,
          statusFont: getComputedStyle(status).fontSize,
          close: r('pd-close'), prev: r('pd-prev'), page: r('pd-page'), next: r('pd-next'), back: r('pd-back'),
          paperBg: getComputedStyle(paper).backgroundColor,
          canvasFilter: getComputedStyle(canvas).filter,
          pixel: [pixel[0], pixel[1], pixel[2]],
          bandBg: band ? getComputedStyle(band).backgroundColor : null,
          bandBlend: band ? getComputedStyle(band).mixBlendMode : null,
          overflow: inner.filter((item) => item.left < panelRect.left - 1 || item.right > panelRect.right + 1).map((item) => item.id),
          docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(chrome.headH).toBe(73);
      expect(chrome.headPadding).toBe(width <= 760 ? '14px' : '18px');
      expect(chrome.statusMinH).toBe('40px');
      expect(chrome.statusFont).toBe('12px');
      expect(chrome.close).toMatchObject({ w: 44, h: 44 });
      expect(chrome.prev).toMatchObject({ w: 44, h: 44 });
      expect(chrome.page).toMatchObject({ w: 44, h: 44 });
      expect(chrome.next).toMatchObject({ w: 44, h: 44 });
      expect(chrome.back.h).toBe(44);
      expect(chrome.paperBg).toBe('rgb(255, 255, 255)');
      expect(chrome.canvasFilter).toBe('none');
      expect(chrome.pixel).toEqual([255, 255, 255]);
      expect(chrome.bandBg).toBe('rgb(255, 234, 127)');
      expect(chrome.bandBlend).toBe('multiply');
      expect(chrome.overflow).toEqual([]);
      expect(chrome.docOverflow).toBeLessThanOrEqual(0);
    }
  }

  // 1100 / 1099 boundary layout
  for (const [width, layout] of [[1100, 'side'], [1099, 'full']] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ colorScheme: 'light' });
    stagePdfFixture('aqs-20.pdf');
    await gotoFixture(page, 'pdf-entry');
    await expect(page.getByTestId('sh-app')).toHaveAttribute('data-pdf-layout', layout);
    await page.getByTestId('ls-orig-link').click();
    await waitPanelReady(page, 3, true);
    const panel = await page.getByTestId('pd-panel').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), position: getComputedStyle(el).position };
    });
    if (layout === 'side') {
      expect(panel.position).toBe('static');
      expect(panel.w).toBeLessThan(width);
    } else {
      expect(panel).toMatchObject({ x: 0, y: 0, w: 1099, h: 800, position: 'fixed' });
    }
  }

  // 320 layout only
  await page.setViewportSize({ width: 320, height: 844 });
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  const at320 = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="pd-panel"]')!.getBoundingClientRect();
    const out = [...document.querySelectorAll<HTMLElement>('[data-testid="pd-panel"] [data-testid]')]
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.left < panel.left - 1 || r.right > panel.right + 1); })
      .map((el) => el.dataset.testid);
    return { panelW: Math.round(panel.width), overflow: out, docOverflow: document.documentElement.scrollWidth - window.innerWidth };
  });
  expect(at320.panelW).toBe(320);
  expect(at320.overflow).toEqual([]);
  expect(at320.docOverflow).toBeLessThanOrEqual(0);

  // 125% font scale layout only
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoFixture(page, 'pdf-entry');
  await page.evaluate(() => document.documentElement.style.setProperty('--font-scale', '1.25'));
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  const at125 = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="pd-panel"]')!;
    const pr = panel.getBoundingClientRect();
    const clipped = [...panel.querySelectorAll<HTMLElement>('[data-testid]')]
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.left < pr.left - 1 || r.right > pr.right + 1); })
      .map((el) => el.dataset.testid);
    return { overflow: clipped, docOverflow: document.documentElement.scrollWidth - window.innerWidth, layout: document.querySelector('[data-testid="sh-app"]')?.getAttribute('data-pdf-layout') };
  });
  expect(at125.layout).toBe('side');
  expect(at125.overflow).toEqual([]);
  expect(at125.docOverflow).toBeLessThanOrEqual(0);

  // 300/300 readable, accessible page input
  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => document.documentElement.style.removeProperty('--font-scale'));
  stagePdfFixture('aqs-300.pdf');
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  await page.getByTestId('pd-page').fill('300');
  await page.getByTestId('pd-page').press('Enter');
  await waitPanelReady(page, 300, false);
  expect(await snapPanel(page)).toMatchObject({
    state: 'ready', page: '300', status: '第 300 页 · 引用位于第 3 页', pageValue: '300', total: '/ 300',
  });
  await expect(page.getByRole('textbox', { name: '当前页码，输入后按回车跳转' })).toHaveValue('300');
  await page.getByTestId('pd-back').click();
  await waitPanelReady(page, 3, true);

  // long filename + long paragraph (390)
  await page.setViewportSize({ width: 390, height: 844 });
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-long');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, false);
  const longCase = await page.evaluate(() => {
    const title = document.querySelector<HTMLElement>('[data-testid="pd-title"]')!;
    const style = getComputedStyle(title);
    const orig = document.querySelector<HTMLElement>('[data-testid="ls-orig-text"]')!;
    const expected = ('深入理解 JVM 第 3 章 ' + '超长课程标题'.repeat(60)).slice(0, 300);
    return {
      textOverflow: style.textOverflow, whiteSpace: style.whiteSpace, overflow: style.overflow,
      clipped: title.scrollWidth > title.clientWidth,
      titleAttr: title.getAttribute('title'),
      titleText: title.textContent,
      accessibleName: title.getAttribute('aria-label') || title.textContent,
      expected,
      origOverflow: orig.scrollWidth - orig.clientWidth,
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(longCase.textOverflow).toBe('ellipsis');
  expect(longCase.whiteSpace).toBe('nowrap');
  expect(longCase.overflow).toBe('hidden');
  expect(longCase.clipped).toBe(true);
  expect(longCase.titleAttr).toBe(longCase.expected);
  expect(longCase.titleText).toBe(longCase.expected);
  expect(longCase.origOverflow).toBeLessThanOrEqual(0);
  expect(longCase.docOverflow).toBeLessThanOrEqual(0);
});

test('S-04 shell/nav positions stay unchanged outside the preview; wide split vs narrow full without navigation', async ({ page }) => {
  const shellRects = async (): Promise<Record<string, unknown> & { items: string[] }> => page.evaluate(() => {
    const out: Record<string, string> = {};
    for (const id of ['sh-app', 'sh-side', 'sh-logo', 'sh-main']) {
      const r = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.getBoundingClientRect();
      out[id] = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`;
    }
    const items = [...document.querySelectorAll<HTMLElement>('[data-testid="sh-nav-item"]')].map((el) => {
      const r = el.getBoundingClientRect();
      return `${el.dataset.target}:${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`;
    });
    return { ...out, items };
  });
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await stagePdfFixture('aqs-20.pdf');
    await page.goto('/dev/frames?state=lesson-source');
    const web = await shellRects();
    await gotoFixture(page, 'pdf-entry');
    const closedTop = await shellRects();
    expect(closedTop['sh-app']).toBe(web['sh-app']);
    expect(closedTop['sh-side']).toBe(web['sh-side']);
    expect(closedTop.items).toEqual(web.items);
    expect(closedTop['sh-logo']).toBe(web['sh-logo']);
    expect(closedTop['sh-main']).toBe(web['sh-main']);
    if (width === 390) await scrollPhoneEntryIntoPlace(page);
    const closed = await shellRects();

    const url = page.url();
    const historyLength = await page.evaluate(() => history.length);
    const pagesBefore = page.context().pages().length;
    let popup = false;
    page.context().once('page', () => { popup = true; });
    await page.getByTestId('ls-orig-link').click();
    await waitPanelReady(page, 3, true);
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    expect(page.context().pages().length).toBe(pagesBefore);
    expect(popup).toBe(false);
    await expect(page.getByTestId('ls-card').first()).toHaveAttribute('data-open', 'true');
    await expect(page.getByTestId('ls-card').nth(1)).toHaveAttribute('data-open', 'false');
    const opened = await shellRects();
    expect(opened['sh-app']).toBe(closed['sh-app']);
    expect(opened['sh-side']).toBe(closed['sh-side']);
    expect(opened.items).toEqual(closed.items);
    const panelInside = await page.evaluate(() => !!document.querySelector('[data-testid="sh-app"] [data-testid="pd-panel"]'));
    expect(panelInside).toBe(true);
    const panel = await rectOf(page, 'pd-panel');
    if (width === 1280) {
      const main = await rectOf(page, 'sh-main');
      expect(main.x + main.w).toBe(Math.round(panel.x));
      expect(Math.round(panel.y)).toBe(0);
    } else {
      expect(panel).toMatchObject({ x: 0, y: 0, w: 390, h: 844 });
    }
  }
});

test('S-05 status precedence and dot/mark rules across valid, invalid, other, noquote, loading and error', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  let snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'ready', status: '已定位引用 · 第 3 页', tone: 'found', dotCount: 1, quoteCount: 1 });

  // invalid on a matched page keeps mark and shows the red dot
  await page.getByTestId('pd-page').fill('0');
  await page.getByTestId('pd-page').press('Enter');
  snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'ready', status: '请输入 1–20 之间的页码，仍停在第 3 页。', tone: 'invalid', dotCount: 1, quoteCount: 1, paperPage: '3' });
  // fix and go to other page
  await page.getByTestId('pd-page').fill('4');
  await page.getByTestId('pd-page').press('Enter');
  await waitPanelReady(page, 4, false);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'ready', status: '第 4 页 · 引用位于第 3 页', tone: '', dotCount: 0, quoteCount: 0 });

  // loading hides any stale mark and dot
  await setSeam(page, { pageDelayMs: { '3': 250 } });
  await page.getByTestId('pd-back').click();
  await waitPanelState(page, 'loading', 3);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'loading', page: '3', status: '页面加载中', tone: '', dotCount: 0, quoteCount: 0, paperPage: null });
  await waitPanelReady(page, 3, true);
  await setSeam(page, null);

  // error shows red text without dot and no mark
  await page.route('**/files/*.pdf', (route) => route.fulfill({ status: 404, body: 'missing' }));
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelState(page, 'error', 3);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'error', status: '页面尚未加载', tone: 'invalid', dotCount: 0, quoteCount: 0 });
  await page.unroute('**/files/*.pdf');

  // invalid input on a no-match page: red text without dot or mark
  stagePdfFixture('aqs-20-noquote.pdf');
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, false);
  await page.getByTestId('pd-page').fill('21');
  await page.getByTestId('pd-page').press('Enter');
  snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'ready', status: '请输入 1–20 之间的页码，仍停在第 3 页。', tone: 'invalid', dotCount: 0, quoteCount: 0, paperPage: '3' });
});

test('B-01 real Enter/click and mobile tap load the physical citation with split-run quote visible and no external tab', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'light' });
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-entry');
  const pagesBefore = page.context().pages().length;
  let popup = false;
  page.context().once('page', () => { popup = true; });
  const urlBefore = page.url();
  const trigger = page.getByTestId('ls-orig-link');
  await trigger.focus();
  const started = Date.now();
  await page.keyboard.press('Enter');
  await waitPanelReady(page, 3, true);
  expect(Date.now() - started).toBeLessThan(10_000);
  expect(page.context().pages().length).toBe(pagesBefore);
  expect(popup).toBe(false);
  expect(page.url()).toBe(urlBefore);
  expect(page.url()).not.toContain('/files/');
  const geometry = await page.evaluate(() => {
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]')!;
    const quote = document.querySelector<HTMLElement>('[data-testid="pd-quote"]')!;
    const viewport = document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!;
    const spans = [...paper.querySelectorAll('span')].filter((span) => !quote.contains(span));
    const pieces = ['AQS 用状态位和', '等待队列实现', '独占与共享同步器。'];
    const pieceSpans = pieces.map((piece) => spans.find((span) => span.textContent === piece) ?? null);
    const pieceRects = pieceSpans.map((span) => {
      if (!span) return null;
      const rect = span.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    });
    const pr = paper.getBoundingClientRect();
    const qr = quote.getBoundingClientRect();
    const vr = viewport.getBoundingClientRect();
    const bands = [...quote.querySelectorAll('span')].map((span) => {
      const rect = span.getBoundingClientRect();
      return { top: rect.top, height: rect.height, width: rect.width, left: rect.left };
    });
    return {
      spanTexts: spans.map((span) => span.textContent ?? ''),
      pieceRects,
      paper: { left: pr.left, top: pr.top, right: pr.right, bottom: pr.bottom },
      quote: { left: qr.left, top: qr.top, right: qr.right, bottom: qr.bottom, width: qr.width, height: qr.height },
      viewport: { top: vr.top, bottom: vr.bottom, height: vr.height, scrollTop: viewport.scrollTop },
      bands,
      linksInPanel: document.querySelectorAll('[data-testid="pd-panel"] a').length,
    };
  });
  for (const piece of ['AQS 用状态位和', '等待队列实现', '独占与共享同步器。']) {
    expect(geometry.spanTexts).toContain(piece);
  }
  expect(geometry.pieceRects.every(Boolean)).toBe(true);
  const minLeft = Math.min(...geometry.pieceRects.map((r) => r!.left));
  const maxRight = Math.max(...geometry.pieceRects.map((r) => r!.right));
  expect(Math.abs(geometry.quote.left - minLeft)).toBeLessThanOrEqual(2);
  expect(Math.abs(geometry.quote.right - maxRight)).toBeLessThanOrEqual(2);
  expect(geometry.quote.left).toBeGreaterThanOrEqual(geometry.paper.left);
  expect(geometry.quote.right).toBeLessThanOrEqual(geometry.paper.right);
  expect(geometry.quote.top - geometry.viewport.top).toBeGreaterThanOrEqual(14);
  expect(geometry.quote.bottom - geometry.viewport.top).toBeLessThanOrEqual(geometry.viewport.height * 0.69);
  expect(geometry.viewport.scrollTop).toBe(0);
  expect(geometry.linksInPanel).toBe(0);
  expect(geometry.bands).toHaveLength(3);
  for (const band of geometry.bands) expect(band.height / geometry.quote.height).toBeCloseTo(0.54, 1);

  // mobile tap
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoFixture(page, 'pdf-entry');
  await scrollPhoneEntryIntoPlace(page);
  const box = await page.getByTestId('ls-orig-link').boundingBox();
  expect(box).not.toBeNull();
  await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await waitPanelReady(page, 3, true);
  let snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'ready', page: '3', layout: 'full', open: 'true', active: 'pd-close', quoteVisible: true, status: '已定位引用 · 第 3 页' });

  // delayed load never reports fake success before the PDF resolves
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoFixture(page, 'pdf-entry');
  await setSeam(page, { openDelayMs: 350 });
  await page.getByTestId('ls-orig-link').click();
  await waitPanelState(page, 'loading', 3);
  const loading = await snapPanel(page);
  expect(loading).toMatchObject({ state: 'loading', paperPage: null, quoteCount: 0, total: '', status: '打开后将定位引用', tone: '', backVisible: false });
  await waitPanelReady(page, 3, true);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'ready', page: '3', quoteCount: 1, status: '已定位引用 · 第 3 页' });
  await setSeam(page, null);
});

test('B-02 arrows, typed page, boundaries, Back and scroll positioning follow the real count', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'light' });
  await openAndWaitReady(page, 'pdf-entry', 'aqs-20-long.pdf', 3, true);

  const upper = await page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!;
    const quote = document.querySelector<HTMLElement>('[data-testid="pd-quote"]')!;
    const vr = viewport.getBoundingClientRect();
    const qr = quote.getBoundingClientRect();
    return { scrollTop: viewport.scrollTop, top: qr.top - vr.top, bottom: qr.bottom - vr.top, height: vr.height };
  });
  expect(upper.scrollTop).toBe(0);
  expect(upper.top).toBeGreaterThanOrEqual(14);
  expect(upper.bottom).toBeLessThanOrEqual(upper.height * 0.69);

  await page.getByTestId('pd-next').click();
  await waitPanelReady(page, 4, false);
  expect(await snapPanel(page)).toMatchObject({
    state: 'ready', page: '4', status: '第 4 页 · 引用位于第 3 页', pageValue: '4', total: '/ 20',
    prevDisabled: false, nextDisabled: false, backVisible: true, quoteCount: 0, active: 'pd-next',
  });

  // typed page 19 → input keeps focus
  await page.getByTestId('pd-page').fill('19');
  await page.getByTestId('pd-page').press('Enter');
  await waitPanelReady(page, 19, false);
  expect((await snapPanel(page)).active).toBe('pd-page');
  // next arrow from page 19 reaches last page; arrow becomes disabled → focus goes to page field
  await page.getByTestId('pd-next').click();
  await waitPanelReady(page, 20, false);
  let snap = await snapPanel(page);
  expect(snap).toMatchObject({
    state: 'ready', page: '20', status: '第 20 页 · 引用位于第 3 页', pageValue: '20', nextDisabled: true, prevDisabled: false, active: 'pd-page',
  });
  // no wrap past the last page
  await page.getByTestId('pd-next').evaluate((el) => (el as HTMLButtonElement).click());
  await page.waitForTimeout(120);
  expect((await snapPanel(page)).page).toBe('20');

  // page 2 → prev reaches page 1; prev disabled and focus falls to the page field
  await page.getByTestId('pd-page').fill('2');
  await page.getByTestId('pd-page').press('Enter');
  await waitPanelReady(page, 2, false);
  await page.getByTestId('pd-prev').click();
  await waitPanelReady(page, 1, false);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({
    state: 'ready', page: '1', status: '第 1 页 · 引用位于第 3 页', pageValue: '1', prevDisabled: true, nextDisabled: false, active: 'pd-page',
  });
  await page.getByTestId('pd-prev').evaluate((el) => (el as HTMLButtonElement).click());
  await page.waitForTimeout(120);
  expect((await snapPanel(page)).page).toBe('1');

  // Back returns to the stored citation page
  await page.getByTestId('pd-back').click();
  await waitPanelReady(page, 3, true);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'ready', page: '3', status: '已定位引用 · 第 3 页', active: 'pd-back', quoteCount: 1 });

  // scroll PDF away, then Back realigns only the PDF viewport
  const scrollState = await page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!;
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]')!;
    viewport.scrollTop = viewport.scrollHeight - viewport.clientHeight;
    const vr = viewport.getBoundingClientRect();
    const qr = document.querySelector<HTMLElement>('[data-testid="pd-quote"]')!.getBoundingClientRect();
    return {
      scrollTop: viewport.scrollTop,
      max: viewport.scrollHeight - viewport.clientHeight,
      quoteTop: qr.top - vr.top,
      viewHeight: vr.height,
      courseTop: main.scrollTop,
      windowY: window.scrollY,
    };
  });
  expect(scrollState.max).toBeGreaterThan(0);
  expect(scrollState.quoteTop < 14 || scrollState.quoteTop + 20 > scrollState.viewHeight * 0.69).toBe(true);
  await page.getByTestId('pd-back').click();
  const afterBack = await page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!;
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]')!;
    const vr = viewport.getBoundingClientRect();
    const qr = document.querySelector<HTMLElement>('[data-testid="pd-quote"]')!.getBoundingClientRect();
    return { scrollTop: viewport.scrollTop, quoteTop: qr.top - vr.top, viewHeight: vr.height, courseTop: main.scrollTop, windowY: window.scrollY };
  });
  const targetOffset = Math.min(158, afterBack.viewHeight * 0.28);
  expect(Math.abs(afterBack.quoteTop - targetOffset)).toBeLessThanOrEqual(2);
  expect(afterBack.courseTop).toBe(scrollState.courseTop);
  expect(afterBack.windowY).toBe(scrollState.windowY);
  expect(afterBack.scrollTop).toBeLessThan(scrollState.scrollTop);

  // single-page boundaries
  stagePdfFixture('single-page.pdf');
  await gotoFixture(page, 'pdf-single');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 1, true);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({
    state: 'ready', page: '1', status: '已定位引用 · 第 1 页', pageValue: '1', total: '/ 1',
    prevDisabled: true, nextDisabled: true, backVisible: true, quoteCount: 1,
  });
});

test('B-03 invalid drafts preserve the rendered page, scroll and mark; valid input recovers with canonical digits', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAndWaitReady(page, 'pdf-entry', 'aqs-20-long.pdf', 3, true);
  await page.getByTestId('pd-viewport').evaluate((el) => { (el as HTMLElement).scrollTop = 36; });
  await page.waitForTimeout(50);

  const readStable = () => page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!;
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]')!.getBoundingClientRect();
    const quote = document.querySelector<HTMLElement>('[data-testid="pd-quote"]')!.getBoundingClientRect();
    return {
      scrollTop: viewport.scrollTop,
      paper: { top: paper.top, left: paper.left, width: paper.width, height: paper.height },
      quote: { top: quote.top, left: quote.left, width: quote.width, height: quote.height },
    };
  });
  const baseline = await readStable();
  const input = page.getByTestId('pd-page');
  for (const draft of ['', '  ', '0', '-1', 'NaN', '1.5', '21', '1e2', '+3', '3.0']) {
    await input.fill(draft);
    await input.press('Enter');
    const snap = await snapPanel(page);
    expect(snap, `draft ${JSON.stringify(draft)}`).toMatchObject({
      state: 'ready', page: '3', status: '请输入 1–20 之间的页码，仍停在第 3 页。', tone: 'invalid', dotCount: 1,
      quoteCount: 1, paperPage: '3', pageValue: draft, pageInvalid: 'true', active: 'pd-page',
    });
    const selection = await input.evaluate((el) => ({ start: (el as HTMLInputElement).selectionStart, end: (el as HTMLInputElement).selectionEnd }));
    expect(selection).toEqual({ start: 0, end: draft.length });
    expect(await readStable()).toEqual(baseline);
  }

  // leading zeroes canonicalize and recover; real DOM input events
  await input.fill('004');
  await input.press('Enter');
  await waitPanelReady(page, 4, false);
  const snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'ready', page: '4', status: '第 4 页 · 引用位于第 3 页', pageValue: '4', pageInvalid: null, quoteCount: 0, active: 'pd-page' });

  // mobile submit (requestSubmit) and Enter are equivalent
  await input.fill('5');
  await page.getByTestId('pd-nav').evaluate((form) => (form as HTMLFormElement).requestSubmit());
  await waitPanelReady(page, 5, false);
  expect(await snapPanel(page)).toMatchObject({ page: '5', pageValue: '5', status: '第 5 页 · 引用位于第 3 页' });
  await input.fill('6');
  await input.press('Enter');
  await waitPanelReady(page, 6, false);
  expect(await snapPanel(page)).toMatchObject({ page: '6', pageValue: '6' });

  // trimmed input accepted and canonicalized
  await input.fill(' 7 ');
  await input.press('Enter');
  await waitPanelReady(page, 7, false);
  expect(await snapPanel(page)).toMatchObject({ page: '7', pageValue: '7' });
});

test('B-04 matching fixtures: unverified, ambiguous, context-resolved, opposing sides, combining mark, mismatch, absent and cross-page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  await openAndWaitReady(page, 'pdf-unverified', 'aqs-20.pdf', 3, false);
  expect(await snapPanel(page)).toMatchObject({
    state: 'ready', page: '3', status: '已打开第 3 页，未能准确定位原句', tone: '', dotCount: 0, quoteCount: 0, paperPage: '3', backVisible: true,
  });

  await openAndWaitReady(page, 'pdf-ambiguous', 'ambiguous.pdf', 1, false);
  expect(await snapPanel(page)).toMatchObject({ state: 'ready', page: '1', status: '已打开第 1 页，未能准确定位原句', quoteCount: 0 });

  await openAndWaitReady(page, 'pdf-opposing', 'opposing-context.pdf', 1, false);
  expect(await snapPanel(page)).toMatchObject({ state: 'ready', page: '1', status: '已打开第 1 页，未能准确定位原句', quoteCount: 0 });

  await openAndWaitReady(page, 'pdf-mismatch', 'single-page.pdf', 1, false);
  expect(await snapPanel(page)).toMatchObject({ state: 'ready', page: '1', status: '已打开第 1 页，未能准确定位原句', quoteCount: 0 });

  await openAndWaitReady(page, 'pdf-notarget', 'single-page.pdf', 1, false);
  expect(await snapPanel(page)).toMatchObject({ state: 'ready', page: '1', status: '已打开第 1 页，未能准确定位原句', quoteCount: 0 });

  await openAndWaitReady(page, 'pdf-crosspage', 'aqs-20.pdf', 3, false);
  expect(await snapPanel(page)).toMatchObject({ state: 'ready', page: '3', status: '已打开第 3 页，未能准确定位原句', quoteCount: 0 });

  // context-resolved: highlight sits on the first occurrence line, not the second
  await openAndWaitReady(page, 'pdf-context', 'context-resolve.pdf', 1, true);
  const context = await page.evaluate(() => {
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]')!;
    const quote = document.querySelector<HTMLElement>('[data-testid="pd-quote"]')!.getBoundingClientRect();
    const spans = [...paper.querySelectorAll('span')].filter((span) => !document.querySelector('[data-testid="pd-quote"]')!.contains(span));
    const find = (text: string) => spans.find((span) => (span.textContent ?? '').includes(text))?.getBoundingClientRect() ?? null;
    const first = find('前文甲');
    const second = find('前文丙');
    return {
      quote: { top: quote.top, bottom: quote.bottom },
      first: first ? { top: first.top, bottom: first.bottom } : null,
      second: second ? { top: second.top, bottom: second.bottom } : null,
    };
  });
  expect(context.first).not.toBeNull();
  expect(context.second).not.toBeNull();
  expect(context.quote.top).toBeGreaterThanOrEqual(context.first!.top - 3);
  expect(context.quote.bottom).toBeLessThanOrEqual(context.first!.bottom + 4);
  expect(context.quote.bottom).toBeLessThan(context.second!.top);
  expect(await snapPanel(page)).toMatchObject({ state: 'ready', page: '1', status: '已定位引用 · 第 1 页', tone: 'found', dotCount: 1, quoteCount: 1 });

  // split combining mark across real runs: Cafe + combining acute maps to Café
  await openAndWaitReady(page, 'pdf-combining', 'combining.pdf', 1, true);
  const combining = await page.evaluate(() => {
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]')!;
    const quote = document.querySelector<HTMLElement>('[data-testid="pd-quote"]')!.getBoundingClientRect();
    const spans = [...paper.querySelectorAll('span')].filter((span) => !document.querySelector('[data-testid="pd-quote"]')!.contains(span));
    const cafe = spans.find((span) => span.textContent === 'Cafe');
    const mark = spans.find((span) => span.textContent === '\u0301');
    const cafeRect = cafe?.getBoundingClientRect() ?? null;
    return { hasCafe: !!cafe, hasMark: !!mark, quoteLeft: quote.left, quoteRight: quote.right, cafe: cafeRect ? { left: cafeRect.left, right: cafeRect.right } : null };
  });
  expect(combining.hasCafe).toBe(true);
  expect(combining.hasMark).toBe(true);
  expect(combining.cafe).not.toBeNull();
  expect(combining.quoteLeft).toBeLessThanOrEqual(combining.cafe!.left + 2);
  expect(combining.quoteRight).toBeGreaterThanOrEqual(combining.cafe!.right - 2);
});

test('B-04 provenance and missing text: page-1 truth, OD2 browse-only, unverified text, no-text visual page and text-layer failure', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // true known page 1 matches on page 1
  await openAndWaitReady(page, 'pdf-page1', 'aqs-20-page1.pdf', 1, true);
  expect(await snapPanel(page)).toMatchObject({
    state: 'ready', page: '1', status: '已定位引用 · 第 1 页', tone: 'found', dotCount: 1, quoteCount: 1, backVisible: true, prevDisabled: true,
  });

  // unknown provenance: neutral CTA + meta, browse page 1 without a match even though page 1 has the exact sentence
  stagePdfFixture('aqs-20-page1.pdf');
  await gotoFixture(page, 'pdf-browse');
  await page.getByTestId('ls-srcbtn').click();
  await expect(page.getByTestId('ls-srcbtn')).toHaveText('查看原文');
  await expect(page.getByTestId('ls-orig-link')).toHaveCount(0);
  await page.getByTestId('ls-srcbtn').click();
  await expect(page.getByTestId('ls-orig-meta')).toHaveText('原文 · 没有可用的引用页码 · 引用已校验');
  await expect(page.getByTestId('ls-orig-link')).toHaveText('预览 PDF');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 1, false);
  expect(await snapPanel(page)).toMatchObject({
    state: 'ready', page: '1', status: '第 1 页 · 没有可用的引用页码', tone: '', dotCount: 0, quoteCount: 0, backVisible: false, prevDisabled: true,
  });

  // invalid provenance behaves the same as unknown (OD2 default), ignoring legacy where.page
  stagePdfFixture('aqs-20-page1.pdf');
  await gotoFixture(page, 'pdf-invalid');
  await expect(page.getByTestId('ls-orig-meta')).toHaveText('原文 · 没有可用的引用页码 · 引用已校验');
  await expect(page.getByTestId('ls-orig-link')).toHaveText('预览 PDF');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 1, false);
  expect(await snapPanel(page)).toMatchObject({
    state: 'ready', page: '1', status: '第 1 页 · 没有可用的引用页码', quoteCount: 0, backVisible: false,
  });

  // visual page with no text layer
  await openAndWaitReady(page, 'pdf-entry', 'aqs-20-notext.pdf', 3, false);
  const noText = await page.evaluate(() => {
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]')!;
    const canvas = paper.querySelector('canvas')!;
    const spans = [...paper.querySelectorAll('span')];
    return { spans: spans.length, canvasWidth: canvas.width, paperHeight: Math.round(paper.getBoundingClientRect().height) };
  });
  expect(noText.spans).toBe(0);
  expect(noText.canvasWidth).toBeGreaterThan(0);
  expect(noText.paperHeight).toBeGreaterThan(100);
  expect(await snapPanel(page)).toMatchObject({
    state: 'ready', page: '3', status: '已打开第 3 页，未能准确定位原句', quoteCount: 0, tone: '', dotCount: 0,
  });

  // text-layer failure after a painted valid page: page stays readable, no guessed highlight, no error card
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-entry');
  await setSeam(page, { failTextLayer: true });
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, false);
  const textFail = await page.evaluate(() => ({
    spans: document.querySelectorAll('[data-testid="pd-paper"] span').length,
    errorCard: !!document.querySelector('[data-testid="pd-error"]'),
  }));
  expect(textFail.spans).toBe(0);
  expect(textFail.errorCard).toBe(false);
  expect(await snapPanel(page)).toMatchObject({
    state: 'ready', page: '3', status: '已打开第 3 页，未能准确定位原句', quoteCount: 0, tone: '', dotCount: 0,
  });
  await setSeam(page, null);
});

test('B-04 highlight maps exact real glyph rects, lower 54%, preserves printed pixels and never marks the wrong page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await openAndWaitReady(page, 'pdf-entry', 'aqs-20.pdf', 3, true);
  const exact = await page.evaluate(() => {
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]')!;
    const quote = document.querySelector<HTMLElement>('[data-testid="pd-quote"]')!;
    const pr = paper.getBoundingClientRect();
    const originLeft = pr.left + paper.clientLeft;
    const originTop = pr.top + paper.clientTop;
    const qr = quote.getBoundingClientRect();
    const spans = [...paper.querySelectorAll('span')].filter((span) => !quote.contains(span));
    const pieces = ['AQS 用状态位和', '等待队列实现', '独占与共享同步器。'];
    const rects: { left: number; top: number; right: number; bottom: number; height: number }[] = [];
    for (const piece of pieces) {
      const span = spans.find((item) => item.textContent === piece);
      if (!span || !span.firstChild) continue;
      const text = span.firstChild;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, (text.textContent ?? '').length);
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width > 0 && rect.height > 0) rects.push({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, height: rect.height });
      }
    }
    const before = spans.find((item) => item.textContent === '原文：');
    const beforeRect = before?.getBoundingClientRect() ?? null;
    const bands = [...quote.querySelectorAll('span')].map((band) => {
      const br = band.getBoundingClientRect();
      const style = getComputedStyle(band);
      return { left: br.left - originLeft, top: br.top - originTop, width: br.width, height: br.height, bg: style.backgroundColor, blend: style.mixBlendMode };
    });
    const canvas = paper.querySelector('canvas')!;
    const ctx = canvas.getContext('2d')!;
    const corner = ctx.getImageData(2, 2, 1, 1).data;
    return {
      paper: { left: pr.left, top: pr.top },
      quote: { left: qr.left - originLeft, top: qr.top - originTop, right: qr.right - originLeft, bottom: qr.bottom - originTop, width: qr.width, height: qr.height },
      rects: rects.map((rect) => ({ left: rect.left - originLeft, top: rect.top - originTop, right: rect.right - originLeft, bottom: rect.bottom - originTop, height: rect.height })),
      beforeRight: beforeRect ? beforeRect.right - originLeft : null,
      bands,
      paperBg: getComputedStyle(paper).backgroundColor,
      canvasFilter: getComputedStyle(canvas).filter,
      corner: [corner[0], corner[1], corner[2]],
      quoteCount: document.querySelectorAll('[data-testid="pd-quote"]').length,
      matches: quote.getAttribute('data-match'),
    };
  });
  expect(exact.quoteCount).toBe(1);
  expect(exact.matches).toBe('unique');
  expect(exact.rects).toHaveLength(3);
  const minLeft = Math.min(...exact.rects.map((r) => r.left));
  const maxRight = Math.max(...exact.rects.map((r) => r.right));
  const minTop = Math.min(...exact.rects.map((r) => r.top));
  const maxBottom = Math.max(...exact.rects.map((r) => r.bottom));
  expect(Math.abs(exact.quote.left - minLeft)).toBeLessThanOrEqual(1);
  expect(Math.abs(exact.quote.right - maxRight)).toBeLessThanOrEqual(1);
  expect(Math.abs(exact.quote.top - minTop)).toBeLessThanOrEqual(1);
  expect(Math.abs(exact.quote.bottom - maxBottom)).toBeLessThanOrEqual(1);
  if (exact.beforeRight !== null) expect(Math.min(...exact.rects.map((r) => r.left))).toBeGreaterThanOrEqual(exact.beforeRight - 1);
  expect(exact.bands).toHaveLength(3);
  for (const band of exact.bands) {
    expect(band.bg).toBe('rgb(255, 234, 127)');
    expect(band.blend).toBe('multiply');
    const matching = exact.rects.find((rect) => Math.abs(rect.left - band.left) <= 1.5 && Math.abs(rect.height * 0.54 - band.height) <= 0.7);
    expect(matching).toBeTruthy();
    expect(band.top - matching!.top).toBeCloseTo(matching!.height * 0.46, 1);
  }
  expect(exact.paperBg).toBe('rgb(255, 255, 255)');
  expect(exact.canvasFilter).toBe('none');
  expect(exact.corner).toEqual([255, 255, 255]);

  // other page: no mark, no stale geometry
  await page.getByTestId('pd-next').click();
  await waitPanelReady(page, 4, false);
  expect(await snapPanel(page)).toMatchObject({ state: 'ready', page: '4', quoteCount: 0, paperPage: '4', tone: '', dotCount: 0 });
  // returning re-lands the same highlight geometry
  await page.getByTestId('pd-back').click();
  await waitPanelReady(page, 3, true);
  expect(await page.locator('[data-testid="pd-quote"]').count()).toBe(1);
});

test('B-05 missing, corrupt, password-protected and out-of-range PDFs fail recoverably without exposing internals', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  stagePdfFixture('aqs-20.pdf');

  // missing: first request 404, retry reopens the document and succeeds
  let requests = 0;
  await page.route('**/files/*.pdf', async (route) => {
    requests += 1;
    if (requests === 1) await route.fulfill({ status: 404, body: 'missing' });
    else await route.continue();
  });
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelState(page, 'error', 3);
  let snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'error', page: '3', status: '页面尚未加载', tone: 'invalid', dotCount: 0, errorText: 'PDF 暂时打不开 可以重试，或返回课程继续学习。 重试', retryCount: 1, quoteCount: 0 });
  const errorText = await page.getByTestId('pd-panel').innerText();
  expect(errorText).not.toContain('/data');
  expect(errorText).not.toContain('InvalidPDF');
  expect(errorText).not.toContain('Password');
  await page.getByTestId('pd-retry').click();
  await waitPanelReady(page, 3, true);
  expect(requests).toBe(2);
  expect(await snapPanel(page)).toMatchObject({ state: 'ready', page: '3', status: '已定位引用 · 第 3 页', quoteCount: 1 });
  await page.unroute('**/files/*.pdf');

  // corrupt bytes
  stagePdfFixture('corrupt.pdf');
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelState(page, 'error', 3);
  expect(await snapPanel(page)).toMatchObject({ state: 'error', page: '3', status: '页面尚未加载', retryCount: 1, quoteCount: 0 });
  await page.getByTestId('pd-close').click();
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(page.getByTestId('ls-orig-link')).toBeFocused();

  // password protected
  stagePdfFixture('encrypted.pdf');
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelState(page, 'error', 3);
  expect(await snapPanel(page)).toMatchObject({ state: 'error', page: '3', status: '页面尚未加载', retryCount: 1, quoteCount: 0 });
  expect(await page.locator('[data-testid="pd-panel"] input[type="password"]').count()).toBe(0);
  await page.getByTestId('pd-close').click();

  // known out-of-range page: OD1 unified error, never clamped, retry still fails on the same known page
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-oob');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelState(page, 'error', 99);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'error', page: '99', status: '页面尚未加载', tone: 'invalid', dotCount: 0, retryCount: 1, quoteCount: 0, paperPage: null });
  await page.getByTestId('pd-retry').click();
  await waitPanelState(page, 'error', 99);
  await page.waitForTimeout(100);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'error', page: '99', status: '页面尚未加载', quoteCount: 0, paperPage: null });
  await page.getByTestId('pd-close').click();
  await expect(page.getByTestId('ls-orig-link')).toBeFocused();
});

test('B-05 page-4 render failure keeps the failed page, retry focus proxy, manual focus, duplicate retry and pending close', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAndWaitReady(page, 'pdf-entry', 'aqs-20.pdf', 3, true);
  await page.evaluate(() => {
    const holder = window as unknown as { __panelLog?: string[] };
    holder.__panelLog = [];
    const panel = document.querySelector('[data-testid="pd-panel"]')!;
    const record = () => holder.__panelLog!.push(`${panel.getAttribute('data-state')}:${panel.getAttribute('data-page')}`);
    record();
    new MutationObserver(record).observe(panel, { attributes: true, attributeFilter: ['data-state', 'data-page'] });
  });
  const panelLog = () => page.evaluate(() => [...((window as unknown as { __panelLog?: string[] }).__panelLog ?? [])]);

  // fail page 4 after the page-3 success
  await setSeam(page, { pageDelayMs: { '4': 180 }, failPages: { '4': 1 }, log: [] });
  await page.getByTestId('pd-next').click();
  await waitPanelState(page, 'loading', 4);
  let snap = await snapPanel(page);
  expect(snap).toMatchObject({
    state: 'loading', page: '4', status: '页面加载中', loadingText: '正在加载第 4 页…', paperPage: null, quoteCount: 0,
    total: '', backVisible: false, prevDisabled: true, nextDisabled: true, pageDisabled: true,
  });
  await waitPanelState(page, 'error', 4);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({
    state: 'error', page: '4', status: '页面尚未加载', errorText: 'PDF 暂时打不开 可以重试，或返回课程继续学习。 重试',
    retryCount: 1, paperPage: null, quoteCount: 0, tone: 'invalid', dotCount: 0, active: 'pd-title',
  });
  const logAfterError = await panelLog();
  expect(logAfterError).toContain('loading:4');
  expect(logAfterError.filter((entry) => entry === 'ready:3').length).toBe(1);

  // retry succeeds on page 4 only; heading focus stays and render is requested once
  await setSeam(page, { pageDelayMs: { '4': 180 }, log: [] });
  await page.getByTestId('pd-retry').click();
  await waitPanelState(page, 'loading', 4);
  expect((await snapPanel(page)).active).toBe('pd-title');
  expect((await snapPanel(page)).loadingText).toBe('正在加载第 4 页…');
  await waitPanelReady(page, 4, false);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({
    state: 'ready', page: '4', status: '第 4 页 · 引用位于第 3 页', pageValue: '4', quoteCount: 0, tone: '', dotCount: 0, active: 'pd-title', backVisible: true,
  });
  let seamEntries = await seamLog(page);
  expect(seamEntries.filter((entry) => entry === 'render:start:4')).toHaveLength(1);
  expect(seamEntries.filter((entry) => entry === 'render:done:4')).toHaveLength(1);
  expect((await panelLog()).filter((entry) => entry === 'ready:3').length).toBe(1);

  // back to page 3; then fail page 4 twice to check automatic heading focus restoration on repeat failure
  await page.getByTestId('pd-back').click();
  await waitPanelReady(page, 3, true);
  await setSeam(page, { pageDelayMs: { '4': 80 }, failPages: { '4': 2 }, log: [] });
  await page.getByTestId('pd-next').click();
  await waitPanelState(page, 'error', 4);
  expect((await snapPanel(page))).toMatchObject({ state: 'error', page: '4', active: 'pd-title' });
  await page.getByTestId('pd-retry').click();
  await waitPanelState(page, 'loading', 4);
  expect((await snapPanel(page)).active).toBe('pd-title');
  await waitPanelState(page, 'error', 4);
  expect((await snapPanel(page))).toMatchObject({ state: 'error', page: '4', active: 'pd-retry', retryCount: 1 });
  seamEntries = await seamLog(page);
  expect(seamEntries.filter((entry) => entry === 'render:start:4')).toHaveLength(2);

  // duplicate retry activation while the new render is held → one generation only
  await setSeam(page, { pageDelayMs: { '4': 250 }, log: [] });
  await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>('[data-testid="pd-retry"]')!;
    button.click();
    button.click();
  });
  await waitPanelState(page, 'loading', 4);
  await waitPanelReady(page, 4, false);
  seamEntries = await seamLog(page);
  expect(seamEntries.filter((entry) => entry === 'render:start:4')).toHaveLength(1);
  expect((await snapPanel(page))).toMatchObject({ state: 'ready', page: '4', active: 'pd-title' });

  // manual focus movement during a failing retry is preserved
  await page.getByTestId('pd-back').click();
  await waitPanelReady(page, 3, true);
  await setSeam(page, { pageDelayMs: { '4': 120 }, failPages: { '4': 2 }, log: [] });
  await page.getByTestId('pd-next').click();
  await waitPanelState(page, 'error', 4);
  await page.getByTestId('pd-retry').click();
  await waitPanelState(page, 'loading', 4);
  await page.getByTestId('pd-close').focus();
  await waitPanelState(page, 'error', 4);
  expect(await snapPanel(page)).toMatchObject({ state: 'error', page: '4', active: 'pd-close' });

  // closing a pending retry before it resolves retires the session and restores focus/scroll
  await page.getByTestId('pd-retry').click();
  await waitPanelState(page, 'loading', 4);
  const beforeClose = await page.evaluate(() => ({ panel: !!document.querySelector('[data-testid="pd-panel"]'), active: document.activeElement?.getAttribute('data-testid') }));
  expect(beforeClose).toEqual({ panel: true, active: 'pd-title' });
  await setSeam(page, { pageDelayMs: { '4': 600 }, log: [] });
  await page.getByTestId('pd-close').click();
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(page.getByTestId('ls-orig-link')).toBeFocused();
  await page.waitForTimeout(800);
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(page.getByTestId('pd-error')).toHaveCount(0);
  seamEntries = await seamLog(page);
  expect(seamEntries).toContain('cancel');
  expect(seamEntries).toContain('dispose');
  await setSeam(page, null);
});

test('B-06 delayed renders A→B→A retire old sessions, newest wins in either order, switching course and closing during load', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-entry');
  // expand second card and open its source so two PDF triggers exist in the desktop course
  const secondCard = page.locator('[data-testid="ls-card"][data-card="java-1-2"]');
  await secondCard.locator('[data-testid="ls-card-head"]').click();
  await secondCard.locator('[data-testid="ls-srcbtn"]').click();
  const firstTrigger = page.locator('[data-testid="ls-card"][data-card="java-1-1"] [data-testid="ls-orig-link"]');
  const secondTrigger = page.locator('[data-testid="ls-card"][data-card="java-1-2"] [data-testid="ls-orig-link"]');
  await expect(firstTrigger).toHaveCount(1);
  await expect(secondTrigger).toHaveCount(1);
  await expect(secondTrigger).toHaveText('预览 PDF 第 6 页');

  await page.evaluate(() => {
    const holder = window as unknown as { __panelLog?: string[] };
    holder.__panelLog = [];
    const target = document.querySelector('[data-testid="sh-app"]')!;
    const record = () => {
      const panel = document.querySelector('[data-testid="pd-panel"]');
      if (!panel) return;
      holder.__panelLog!.push(`${panel.getAttribute('data-state')}:${panel.getAttribute('data-page')}`);
    };
    new MutationObserver(record).observe(target, { attributes: true, subtree: true, childList: true, attributeFilter: ['data-state', 'data-page'] });
  });

  // newest result first: A1 (300ms) → B (400ms) → A2 (50ms) wins; retired B/A1 never resolve into the view
  await setSeam(page, { openDelaysMs: [300, 400, 50], log: [] });
  await firstTrigger.click();
  await waitPanelState(page, 'loading', 3);
  await page.waitForTimeout(25);
  await secondTrigger.click();
  await waitPanelState(page, 'loading', 6);
  await page.waitForTimeout(25);
  await firstTrigger.click();
  await waitPanelReady(page, 3, true);
  await page.waitForTimeout(500);
  let snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'ready', page: '3', status: '已定位引用 · 第 3 页', quoteCount: 1, active: 'pd-close' });
  let seamEntries = await seamLog(page);
  expect(seamEntries.filter((entry) => entry === 'open:done')).toHaveLength(1);
  expect(seamEntries.filter((entry) => entry === 'dispose').length).toBeGreaterThanOrEqual(2);
  const logs = await page.evaluate(() => [...((window as unknown as { __panelLog?: string[] }).__panelLog ?? [])]);
  expect(logs.filter((entry) => entry.startsWith('ready:6')).length).toBe(0);

  // newest result second: B finishes first, then A is reopened and wins last
  await page.getByTestId('pd-close').click();
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await setSeam(page, { openDelaysMs: [50, 250], log: [] });
  await secondTrigger.click();
  await waitPanelReady(page, 6, false);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'ready', page: '6', status: '已打开第 6 页，未能准确定位原句', quoteCount: 0 });
  await firstTrigger.click();
  await waitPanelState(page, 'loading', 3);
  await waitPanelReady(page, 3, true);
  snap = await snapPanel(page);
  expect(snap).toMatchObject({ state: 'ready', page: '3', status: '已定位引用 · 第 3 页', quoteCount: 1 });
  await page.waitForTimeout(300);
  expect(await snapPanel(page)).toMatchObject({ page: '3', quoteCount: 1, status: '已定位引用 · 第 3 页' });

  // retry never overlaps an active copy (duplicate calls guarded while loading)
  await page.getByTestId('pd-close').click();
  await setSeam(page, { openDelayMs: 500, log: [] });
  await firstTrigger.click();
  await waitPanelState(page, 'loading', 3);
  await page.getByTestId('pd-close').click();
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(firstTrigger).toBeFocused();
  await page.waitForTimeout(650);
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  seamEntries = await seamLog(page);
  expect(seamEntries).toContain('cancel');
  expect(seamEntries).toContain('dispose');
  expect(seamEntries.filter((entry) => entry === 'open:done')).toHaveLength(0);
  expect(await page.evaluate(() => {
    const nav = document.querySelector('[data-testid="sh-nav-item"][data-target="today"]')!;
    return nav.tagName;
  })).toBe('A');

  await setSeam(page, null);
});

test('B-07 desktop focus, keyboard order, Escape priority, close fallbacks and live scroll anchor', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'light' });
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-entry');
  await page.evaluate(() => window.scrollTo(0, 120));
  await page.waitForTimeout(60);
  const before = await page.evaluate(() => {
    const card = document.querySelector<HTMLElement>('[data-testid="ls-card"][data-card="java-1-1"]')!;
    const trigger = document.querySelector<HTMLElement>('[data-testid="ls-orig-link"]')!;
    return {
      scrollY: window.scrollY,
      cardTop: card.getBoundingClientRect().top,
      triggerTop: trigger.getBoundingClientRect().top,
      url: location.href,
      history: history.length,
    };
  });
  const trigger = page.getByTestId('ls-orig-link');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await waitPanelReady(page, 3, true);
  expect(await snapPanel(page)).toMatchObject({ active: 'pd-close', layout: 'side', open: 'true' });
  const afterOpen = await page.evaluate(() => {
    const card = document.querySelector<HTMLElement>('[data-testid="ls-card"][data-card="java-1-1"]')!;
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]')!;
    const side = document.querySelector<HTMLElement>('[data-testid="sh-side"]')!;
    return {
      cardTop: card.getBoundingClientRect().top,
      mainScrollTop: main.scrollTop,
      mainMax: main.scrollHeight - main.clientHeight,
      mainInert: main.hasAttribute('inert'),
      sideInert: side.hasAttribute('inert'),
      mainAriaHidden: main.getAttribute('aria-hidden'),
      sideAriaHidden: side.getAttribute('aria-hidden'),
    };
  });
  expect(afterOpen.mainInert).toBe(false);
  expect(afterOpen.sideInert).toBe(false);
  expect(afterOpen.mainAriaHidden).toBeNull();
  expect(afterOpen.sideAriaHidden).toBeNull();
  expect(afterOpen.mainMax).toBeGreaterThan(0);
  if (afterOpen.mainScrollTop > 0 && afterOpen.mainScrollTop < afterOpen.mainMax) {
    expect(Math.abs(afterOpen.cardTop - before.cardTop)).toBeLessThanOrEqual(1);
  }

  // desktop tab order flows through the panel and skips the title (-1)
  const order: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Tab');
    order.push(await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName ?? ''));
  }
  expect(order).toEqual(['pd-prev', 'pd-page', 'pd-next', 'pd-back', 'pd-viewport']);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(page.url()).toBe(before.url);
  const afterClose = await page.evaluate(() => ({
    scrollY: window.scrollY,
    cardTop: document.querySelector<HTMLElement>('[data-testid="ls-card"][data-card="java-1-1"]')!.getBoundingClientRect().top,
    triggerTop: document.querySelector<HTMLElement>('[data-testid="ls-orig-link"]')!.getBoundingClientRect().top,
    history: history.length,
  }));
  expect(afterClose.history).toBe(before.history);
  expect(Math.abs(afterClose.cardTop - before.cardTop)).toBeLessThanOrEqual(1);
  expect(Math.abs(afterClose.triggerTop - before.triggerTop)).toBeLessThanOrEqual(1);
  expect(Math.abs(afterClose.scrollY - before.scrollY)).toBeLessThanOrEqual(1);

  // Escape while a course control owns focus closes the preview (desktop is non-modal)
  await trigger.click();
  await waitPanelReady(page, 3, true);
  await page.getByTestId('ls-srcbtn').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // existing nested dialog takes precedence over preview Escape
  await trigger.click();
  await waitPanelReady(page, 3, true);
  await page.getByTestId('mg-card-manage').click();
  await page.getByTestId('mg-card-delete').click();
  await expect(page.getByTestId('mg-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mg-modal')).toHaveCount(0);
  await expect(page.getByTestId('pd-panel')).toBeVisible();
  await expect(page.getByTestId('pd-panel')).toHaveAttribute('data-state', 'ready');
  await page.getByTestId('pd-close').click();
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);

  // fallback 1: origin trigger gone but same card's source toggle survives
  await trigger.click();
  await waitPanelReady(page, 3, true);
  await page.getByTestId('ls-srcbtn').click();
  await expect(page.getByTestId('ls-orig-link')).toHaveCount(0);
  await page.getByTestId('pd-close').click();
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(page.getByTestId('ls-srcbtn')).toBeFocused();

  // fallback 2: card removed → still-current course heading
  await page.getByTestId('ls-srcbtn').click();
  await trigger.click();
  await waitPanelReady(page, 3, true);
  await page.evaluate(() => {
    document.querySelector('[data-testid="ls-card"][data-card="java-1-1"]')?.remove();
  });
  await page.getByTestId('pd-close').click();
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(page.getByTestId('ls-title')).toBeFocused();
});

test('B-07 mobile modal focus trap (ready and loading), frozen background, wheel isolation and exact restore', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-entry');
  await scrollPhoneEntryIntoPlace(page);
  const before = await page.evaluate(() => ({
    scrollY: window.scrollY,
    triggerTop: document.querySelector<HTMLElement>('[data-testid="ls-orig-link"]')!.getBoundingClientRect().top,
    mainScrollTop: document.querySelector<HTMLElement>('[data-testid="sh-main"]')!.scrollTop,
  }));
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  const snap = await snapPanel(page);
  expect(snap).toMatchObject({ active: 'pd-close', layout: 'full', open: 'true', state: 'ready', page: '3' });
  await expect(page.getByTestId('pd-panel')).toHaveAttribute('role', 'dialog');
  await expect(page.getByTestId('pd-panel')).toHaveAttribute('aria-modal', 'true');
  const frozen = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]')!;
    const side = document.querySelector<HTMLElement>('[data-testid="sh-side"]')!;
    const panel = document.querySelector<HTMLElement>('[data-testid="pd-panel"]')!.getBoundingClientRect();
    return {
      scrollY: window.scrollY,
      mainInert: main.hasAttribute('inert'),
      sideInert: side.hasAttribute('inert'),
      mainHidden: main.getAttribute('aria-hidden'),
      sideHidden: side.getAttribute('aria-hidden'),
      overflowHtml: document.documentElement.style.overflow,
      overflowBody: document.body.style.overflow,
      panel: { x: Math.round(panel.x), y: Math.round(panel.y), w: Math.round(panel.width), h: Math.round(panel.height) },
    };
  });
  expect(frozen.mainInert).toBe(true);
  expect(frozen.sideInert).toBe(true);
  expect(frozen.mainHidden).toBe('true');
  expect(frozen.sideHidden).toBe('true');
  expect(frozen.overflowHtml).toBe('hidden');
  expect(frozen.overflowBody).toBe('hidden');
  expect(frozen.panel).toEqual({ x: 0, y: 0, w: 390, h: 844 });
  expect(Math.abs(frozen.scrollY - before.scrollY)).toBeLessThanOrEqual(0.5);

  // wheel over non-scrolling chrome does not move the frozen document or course
  const headBox = await page.getByTestId('pd-head').boundingBox();
  await page.mouse.move(headBox!.x + 40, headBox!.y + 30);
  await page.mouse.wheel(0, 420);
  await page.waitForTimeout(120);
  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(before.scrollY, 1);
  expect(await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="sh-main"]')!.scrollTop)).toBe(before.mainScrollTop);

  // Tab / Shift+Tab trap in ready state
  const forward: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press('Tab');
    forward.push(await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? ''));
  }
  expect(forward).toEqual(['pd-prev', 'pd-page', 'pd-next', 'pd-back', 'pd-viewport', 'pd-close']);
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('pd-viewport');
  // from programmatic title focus, the trap still contains Tab and Shift+Tab
  await page.getByTestId('pd-title').focus();
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('pd-viewport');
  await page.getByTestId('pd-title').focus();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('pd-close');

  // close with Escape restores origin focus and the document scroll offset
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  const afterEscape = await page.evaluate(() => ({
    active: document.activeElement?.getAttribute('data-testid'),
    scrollY: window.scrollY,
    triggerTop: document.querySelector<HTMLElement>('[data-testid="ls-orig-link"]')!.getBoundingClientRect().top,
    mainInert: document.querySelector<HTMLElement>('[data-testid="sh-main"]')!.hasAttribute('inert'),
    overflowHtml: document.documentElement.style.overflow,
  }));
  expect(afterEscape.active).toBe('ls-orig-link');
  expect(afterEscape.mainInert).toBe(false);
  expect(afterEscape.overflowHtml).toBe('');
  expect(Math.abs(afterEscape.scrollY - before.scrollY)).toBeLessThanOrEqual(1);
  expect(Math.abs(afterEscape.triggerTop - before.triggerTop)).toBeLessThanOrEqual(1);

  // loading state trap includes only close + viewport and skips disabled navigation
  await setSeam(page, { openDelayMs: 600 });
  await page.getByTestId('ls-orig-link').click();
  await waitPanelState(page, 'loading', 3);
  expect((await snapPanel(page)).active).toBe('pd-close');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('pd-viewport');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('pd-close');
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('pd-viewport');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(page.getByTestId('ls-orig-link')).toBeFocused();
  await page.waitForTimeout(700);
  await expect(page.getByTestId('pd-error')).toHaveCount(0);
  await setSeam(page, null);

  // mouse close also restores exact origin and offset
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  await page.getByTestId('pd-close').click();
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  const afterClick = await page.evaluate(() => ({
    active: document.activeElement?.getAttribute('data-testid'),
    scrollY: window.scrollY,
    triggerTop: document.querySelector<HTMLElement>('[data-testid="ls-orig-link"]')!.getBoundingClientRect().top,
  }));
  expect(afterClick.active).toBe('ls-orig-link');
  expect(Math.abs(afterClick.scrollY - before.scrollY)).toBeLessThanOrEqual(1);
  expect(Math.abs(afterClick.triggerTop - before.triggerTop)).toBeLessThanOrEqual(1);
});

test('B-07 resize across 1100/1099 preserves page, focus, paper anchor and course anchor in both directions', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'light' });
  await openAndWaitReady(page, 'pdf-entry', 'aqs-20.pdf', 3, true);
  await page.getByTestId('ls-srcbtn').focus();
  const wideBefore = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]')!;
    const card = document.querySelector<HTMLElement>('[data-testid="ls-card"][data-card="java-1-1"]')!;
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]')!.getBoundingClientRect();
    const mr = main.getBoundingClientRect();
    return { cardOffset: card.getBoundingClientRect().top - mr.top, paperWidth: Math.round(paper.width), active: document.activeElement?.getAttribute('data-testid') };
  });
  expect(wideBefore.active).toBe('ls-srcbtn');

  // 1280 → 1099 with course focus: heading receives focus before inert; page/quote stay; course anchor preserved
  await page.setViewportSize({ width: 1099, height: 800 });
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-pdf-layout', 'full');
  await expect(page.getByTestId('pd-panel')).toHaveAttribute('role', 'dialog');
  await page.waitForFunction(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="pd-paper"] canvas');
    return canvas && Math.round(canvas.parentElement!.getBoundingClientRect().width) === 610;
  });
  const narrowState = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]')!;
    const card = document.querySelector<HTMLElement>('[data-testid="ls-card"][data-card="java-1-1"]')!;
    const panel = document.querySelector<HTMLElement>('[data-testid="pd-panel"]')!;
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]')!.getBoundingClientRect();
    return {
      active: document.activeElement?.getAttribute('data-testid') ?? '',
      inPanel: panel.contains(document.activeElement),
      mainInert: main.hasAttribute('inert'),
      cardTop: card.getBoundingClientRect().top,
      paperWidth: Math.round(paper.width),
      quote: !!document.querySelector('[data-testid="pd-quote"]'),
      page: document.querySelector('[data-testid="pd-panel"]')?.getAttribute('data-page'),
      scrollY: window.scrollY,
    };
  });
  expect(narrowState.active).toBe('pd-title');
  expect(narrowState.inPanel).toBe(true);
  expect(narrowState.mainInert).toBe(true);
  expect(narrowState.page).toBe('3');
  expect(narrowState.quote).toBe(true);
  expect(narrowState.paperWidth).toBe(610);
  if (narrowState.scrollY > 0) expect(Math.abs(narrowState.cardTop - wideBefore.cardOffset)).toBeLessThanOrEqual(1);

  // 1099 → 1280: inert removed, focus stays inside preview, course anchor restored
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-pdf-layout', 'side');
  await page.waitForFunction(() => {
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]');
    return paper && Math.round(paper.getBoundingClientRect().width) === 464;
  });
  const wideAgain = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]')!;
    const card = document.querySelector<HTMLElement>('[data-testid="ls-card"][data-card="java-1-1"]')!;
    const panel = document.querySelector<HTMLElement>('[data-testid="pd-panel"]')!;
    return {
      active: document.activeElement?.getAttribute('data-testid') ?? '',
      inPanel: panel.contains(document.activeElement),
      mainInert: main.hasAttribute('inert'),
      cardOffset: card.getBoundingClientRect().top - main.getBoundingClientRect().top,
      mainMax: main.scrollHeight - main.clientHeight,
      mainScrollTop: main.scrollTop,
      page: panel.getAttribute('data-page'),
      quote: !!document.querySelector('[data-testid="pd-quote"]'),
      role: panel.getAttribute('role'),
    };
  });
  expect(wideAgain.inPanel).toBe(true);
  expect(wideAgain.mainInert).toBe(false);
  expect(wideAgain.role).toBeNull();
  expect(wideAgain.page).toBe('3');
  expect(wideAgain.quote).toBe(true);
  if (wideAgain.mainScrollTop > 0 && wideAgain.mainScrollTop < wideAgain.mainMax) {
    expect(Math.abs(wideAgain.cardOffset - wideBefore.cardOffset)).toBeLessThanOrEqual(1);
  }

  // mobile: page 4 scrolled, focus inside viewer, widen then narrow, close restores original course/card
  await page.setViewportSize({ width: 390, height: 844 });
  stagePdfFixture('aqs-20-long.pdf');
  await gotoFixture(page, 'pdf-entry');
  await scrollPhoneEntryIntoPlace(page);
  const mobileBefore = await page.evaluate(() => ({
    scrollY: window.scrollY,
    triggerTop: document.querySelector<HTMLElement>('[data-testid="ls-orig-link"]')!.getBoundingClientRect().top,
  }));
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  await page.getByTestId('pd-next').click();
  await waitPanelReady(page, 4, false);
  await page.getByTestId('pd-viewport').evaluate((el) => { (el as HTMLElement).scrollTop = 140; });
  await page.waitForTimeout(60);
  const oldAnchor = await page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!;
    return { scrollTop: viewport.scrollTop, max: viewport.scrollHeight - viewport.clientHeight, ratio: viewport.scrollTop / Math.max(1, viewport.scrollHeight - viewport.clientHeight) };
  });
  await page.getByTestId('pd-next').focus();
  await page.setViewportSize({ width: 1100, height: 844 });
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-pdf-layout', 'side');
  await page.waitForFunction(() => {
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]');
    return paper && paper.getBoundingClientRect().width > 380 && paper.getBoundingClientRect().width < 410;
  });
  await page.waitForTimeout(80);
  const widened = await page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!;
    const panel = document.querySelector<HTMLElement>('[data-testid="pd-panel"]')!;
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]')!.getBoundingClientRect();
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]')!;
    return {
      active: document.activeElement?.getAttribute('data-testid') ?? '',
      inPanel: panel.contains(document.activeElement),
      page: panel.getAttribute('data-page'),
      paperWidth: Math.round(paper.width),
      quote: !!document.querySelector('[data-testid="pd-quote"]'),
      scrollTop: viewport.scrollTop,
      max: viewport.scrollHeight - viewport.clientHeight,
      mainInert: main.hasAttribute('inert'),
    };
  });
  expect(widened.page).toBe('4');
  expect(widened.quote).toBe(false);
  expect(widened.inPanel).toBe(true);
  expect(widened.mainInert).toBe(false);
  expect(widened.paperWidth).toBeGreaterThan(380);
  const wideFormula = expectedPaperAnchor(oldAnchor, widened.max);
  expect(Math.abs(widened.scrollTop - wideFormula.target)).toBeLessThanOrEqual(1.5);

  // narrow again (1100 → 390) keeps page, anchor and focus inside preview
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-pdf-layout', 'full');
  await page.waitForFunction(() => {
    const paper = document.querySelector<HTMLElement>('[data-testid="pd-paper"]');
    return paper && Math.round(paper.getBoundingClientRect().width) === 370;
  });
  await page.waitForTimeout(80);
  const narrowed = await page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!;
    const panel = document.querySelector<HTMLElement>('[data-testid="pd-panel"]')!;
    return {
      active: document.activeElement?.getAttribute('data-testid') ?? '',
      inPanel: panel.contains(document.activeElement),
      page: panel.getAttribute('data-page'),
      scrollTop: viewport.scrollTop,
      max: viewport.scrollHeight - viewport.clientHeight,
      mainInert: document.querySelector<HTMLElement>('[data-testid="sh-main"]')!.hasAttribute('inert'),
    };
  });
  expect(narrowed.page).toBe('4');
  expect(narrowed.inPanel).toBe(true);
  expect(narrowed.mainInert).toBe(true);
  const narrowFormula = expectedPaperAnchor(widened, narrowed.max);
  expect(Math.abs(narrowed.scrollTop - narrowFormula.target)).toBeLessThanOrEqual(1.5);

  // height-only change (390×844 → 390×744 → 390×844) restores the normalized paper anchor from old scrollTop / oldMax × new max
  const beforeHeight = narrowed;
  await page.setViewportSize({ width: 390, height: 744 });
  await page.waitForFunction(() => document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!.clientHeight === 566);
  await page.waitForTimeout(120);
  const shorter = await page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!;
    return {
      scrollTop: viewport.scrollTop,
      max: viewport.scrollHeight - viewport.clientHeight,
      clientHeight: viewport.clientHeight,
      active: document.activeElement?.getAttribute('data-testid') ?? '',
      page: document.querySelector('[data-testid="pd-panel"]')?.getAttribute('data-page'),
    };
  });
  expect(shorter.page).toBe('4');
  const shorterFormula = expectedPaperAnchor(beforeHeight, shorter.max);
  expect(Math.abs(shorter.scrollTop - shorterFormula.target)).toBeLessThanOrEqual(1.5);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!.clientHeight === 666);
  await page.waitForTimeout(120);
  const restored = await page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('[data-testid="pd-viewport"]')!;
    return {
      scrollTop: viewport.scrollTop,
      max: viewport.scrollHeight - viewport.clientHeight,
      clientHeight: viewport.clientHeight,
      page: document.querySelector('[data-testid="pd-panel"]')?.getAttribute('data-page'),
    };
  });
  expect(restored.page).toBe('4');
  const restoredFormula = expectedPaperAnchor(shorter, restored.max);
  expect(Math.abs(restored.scrollTop - restoredFormula.target)).toBeLessThanOrEqual(1.5);

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  const mobileAfter = await page.evaluate(() => ({
    active: document.activeElement?.getAttribute('data-testid'),
    scrollY: window.scrollY,
    triggerTop: document.querySelector<HTMLElement>('[data-testid="ls-orig-link"]')!.getBoundingClientRect().top,
    inert: document.querySelector<HTMLElement>('[data-testid="sh-main"]')!.hasAttribute('inert'),
  }));
  expect(mobileAfter.active).toBe('ls-orig-link');
  expect(mobileAfter.inert).toBe(false);
  expect(Math.abs(mobileAfter.scrollY - mobileBefore.scrollY)).toBeLessThanOrEqual(1);
  expect(Math.abs(mobileAfter.triggerTop - mobileBefore.triggerTop)).toBeLessThanOrEqual(1);
});

test('B-07 pending resize/close and reduced motion spinner', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-entry');
  await setSeam(page, { openDelayMs: 500, log: [] });
  await page.getByTestId('ls-orig-link').click();
  await waitPanelState(page, 'loading', 3);
  const spinner = page.locator('[data-testid="pd-loading"] span').first();
  await expect(spinner).toBeVisible();
  const motion = await spinner.evaluate((el) => {
    const style = getComputedStyle(el);
    return { name: style.animationName, duration: style.animationDuration };
  });
  expect(motion.name).not.toBe('none');
  expect(motion.duration).toBe('0.75s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await spinner.evaluate((el) => getComputedStyle(el).animationName);
  expect(reduced).toBe('none');
  await expect(page.getByTestId('pd-panel')).toHaveAttribute('data-state', 'loading');
  await expect(page.getByTestId('pd-paper')).toHaveCount(0);

  await page.setViewportSize({ width: 1099, height: 800 });
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-pdf-layout', 'full');
  await waitPanelState(page, 'loading', 3);
  const mid = await snapPanel(page);
  expect(mid).toMatchObject({ state: 'loading', page: '3', status: '打开后将定位引用', loadingText: '正在打开 PDF… 打开后会跳到引用所在页。', paperPage: null, quoteCount: 0 });
  expect(await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="pd-panel"]')!;
    return { inPanel: panel.contains(document.activeElement), inert: document.querySelector<HTMLElement>('[data-testid="sh-main"]')!.hasAttribute('inert') };
  })).toEqual({ inPanel: true, inert: true });

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-pdf-layout', 'side');
  await waitPanelState(page, 'loading', 3);
  expect(await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="sh-main"]')!.hasAttribute('inert'))).toBe(false);
  await page.getByTestId('pd-close').click();
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(page.getByTestId('ls-orig-link')).toBeFocused();
  await page.waitForTimeout(650);
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(page.getByTestId('pd-error')).toHaveCount(0);
  const entries = await seamLog(page);
  expect(entries).toContain('cancel');
  expect(entries).toContain('dispose');
  expect(entries.filter((entry) => entry === 'open:done')).toHaveLength(0);
  await setSeam(page, null);
});

test('B-07 PD-TITLE uses only safe LessonView.title with localized fallback and never exposes UUID/path/origin', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'light' });
  stagePdfFixture('aqs-20.pdf');
  const uuid = '59dd2586-2d71-48e6-9355-d8cd017e2777';

  await gotoFixture(page, 'pdf-uuidtitle');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  let title = page.getByTestId('pd-title');
  await expect(title).toHaveText('PDF 预览');
  expect(await title.getAttribute('title')).toBe('PDF 预览');
  const uuidPanelText = await page.getByTestId('pd-head').innerText();
  expect(uuidPanelText).not.toContain(uuid);
  await expect(page.getByTestId('ls-src')).toContainText(`${uuid}.pdf`);
  await page.getByTestId('pd-close').click();

  await gotoFixture(page, 'pdf-pathtitle');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  title = page.getByTestId('pd-title');
  await expect(title).toHaveText('PDF 预览');
  expect(await title.getAttribute('title')).toBe('PDF 预览');
  expect(await page.getByTestId('pd-head').innerText()).not.toContain('/Users/demo');
  await page.getByTestId('pd-close').click();

  await gotoFixture(page, 'pdf-emptytitle');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  title = page.getByTestId('pd-title');
  await expect(title).toHaveText('PDF 预览');
  expect(await title.getAttribute('title')).toBe('PDF 预览');
  await page.getByTestId('pd-close').click();

  // normal lesson title restored; origin UUID.pdf is not used as the title
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  title = page.getByTestId('pd-title');
  await expect(title).toHaveText('深入理解 JVM 第 3 章.pdf');
  expect(await title.getAttribute('title')).toBe('深入理解 JVM 第 3 章.pdf');
  await expect(page.getByRole('heading', { level: 2, name: '深入理解 JVM 第 3 章.pdf' })).toBeVisible();
});

test('B-06 accepted new generation cancels the previous in-flight render task with no overlap', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAndWaitReady(page, 'pdf-entry', 'aqs-20.pdf', 3, true);

  // scenario 1: silent resize render of page 3 is held; typed navigation to page 4 cancels it
  await setSeam(page, { renderHoldMs: { '3': 500 }, log: [] });
  await page.setViewportSize({ width: 1099, height: 800 });
  await expect(page.getByTestId('sh-app')).toHaveAttribute('data-pdf-layout', 'full');
  await page.waitForFunction(() => [...((window as unknown as { __shixiPdfTest?: { log?: string[] } }).__shixiPdfTest?.log ?? [])].includes('render:task-start:3'));
  expect(await snapPanel(page)).toMatchObject({ state: 'ready', page: '3' });
  await page.getByTestId('pd-page').fill('4');
  await page.getByTestId('pd-page').press('Enter');
  await waitPanelReady(page, 4, false);
  await page.waitForTimeout(650);
  const run1 = await page.evaluate(() => {
    const holder = window as unknown as { __shixiPdfTest?: { log?: string[]; maxInFlightRenders?: number; inFlightRenders?: number } };
    return { log: [...(holder.__shixiPdfTest?.log ?? [])], maxInFlight: holder.__shixiPdfTest?.maxInFlightRenders ?? null, inFlight: holder.__shixiPdfTest?.inFlightRenders ?? null };
  });
  expect(run1.log).toContain('render:cancel-task:3');
  expect(run1.log).not.toContain('render:done:3');
  expect(run1.log.filter((entry) => entry === 'render:task-start:4')).toHaveLength(1);
  expect(run1.maxInFlight).toBeLessThanOrEqual(1);
  expect(run1.inFlight).toBe(0);
  const taskStart3 = run1.log.indexOf('render:task-start:3');
  const cancel3 = run1.log.indexOf('render:cancel-task:3');
  const start4 = run1.log.indexOf('render:task-start:4');
  expect(taskStart3).toBeGreaterThanOrEqual(0);
  expect(cancel3).toBeGreaterThan(taskStart3);
  expect(start4).toBeGreaterThan(cancel3);
  expect(await snapPanel(page)).toMatchObject({ state: 'ready', page: '4', quoteCount: 0, status: '第 4 页 · 引用位于第 3 页', active: 'pd-page' });
  expect(await page.getByTestId('pd-paper').evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(610);

  // scenario 2: duplicate activation while silent resize is held still starts only one next generation
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  await setSeam(page, { renderHoldMs: { '3': 400 }, log: [] });
  await page.setViewportSize({ width: 1099, height: 800 });
  await page.waitForFunction(() => [...((window as unknown as { __shixiPdfTest?: { log?: string[] } }).__shixiPdfTest?.log ?? [])].includes('render:task-start:3'));
  await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>('[data-testid="pd-next"]')!;
    button.click();
    button.click();
  });
  await waitPanelReady(page, 4, false);
  await page.waitForTimeout(520);
  const run2 = await page.evaluate(() => {
    const holder = window as unknown as { __shixiPdfTest?: { log?: string[]; maxInFlightRenders?: number; inFlightRenders?: number } };
    return { log: [...(holder.__shixiPdfTest?.log ?? [])], maxInFlight: holder.__shixiPdfTest?.maxInFlightRenders ?? null, inFlight: holder.__shixiPdfTest?.inFlightRenders ?? null };
  });
  expect(run2.log).toContain('render:cancel-task:3');
  expect(run2.log.filter((entry) => entry === 'render:start:4')).toHaveLength(1);
  expect(run2.log.filter((entry) => entry === 'render:task-start:4')).toHaveLength(1);
  expect(run2.log.filter((entry) => entry === 'render:done:3')).toHaveLength(0);
  expect(run2.maxInFlight).toBeLessThanOrEqual(1);
  expect(run2.inFlight).toBe(0);
  expect(await snapPanel(page)).toMatchObject({ state: 'ready', page: '4', quoteCount: 0 });

  // scenario 3: closing while the silent resize render is in flight cancels/disposes it
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoFixture(page, 'pdf-entry');
  await page.getByTestId('ls-orig-link').click();
  await waitPanelReady(page, 3, true);
  await setSeam(page, { renderHoldMs: { '3': 500 }, log: [] });
  await page.setViewportSize({ width: 1099, height: 800 });
  await page.waitForFunction(() => [...((window as unknown as { __shixiPdfTest?: { log?: string[] } }).__shixiPdfTest?.log ?? [])].includes('render:task-start:3'));
  await page.getByTestId('pd-close').click();
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(page.getByTestId('ls-orig-link')).toBeFocused();
  await page.waitForTimeout(650);
  await expect(page.getByTestId('pd-panel')).toHaveCount(0);
  await expect(page.getByTestId('pd-error')).toHaveCount(0);
  const run3 = await seamLog(page);
  expect(run3).toContain('render:cancel-task:3');
  expect(run3).toContain('cancel');
  expect(run3).toContain('dispose');
  expect(run3).not.toContain('render:done:3');
  await setSeam(page, null);
});

test('B-05 30-second deadline retires the generation, disposes the session and retry reopens with a fresh session', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  stagePdfFixture('aqs-20.pdf');
  await gotoFixture(page, 'pdf-entry');
  await setSeam(page, { deadlineMs: 100, openDelayMs: 500, log: [] });
  await page.getByTestId('ls-orig-link').click();
  await waitPanelState(page, 'loading', 3);
  await waitPanelState(page, 'error', 3, 5000);
  await page.waitForTimeout(550);
  const entries = await seamLog(page);
  expect(entries).toContain('cancel');
  expect(entries).toContain('dispose');
  expect(entries.filter((entry) => entry === 'open:done')).toHaveLength(0);
  const timedOut = await snapPanel(page);
  expect(timedOut).toMatchObject({ state: 'error', page: '3', status: '页面尚未加载', retryCount: 1, quoteCount: 0, tone: 'invalid', dotCount: 0 });
  // retry uses the fresh session and succeeds
  await setSeam(page, null);
  await page.getByTestId('pd-retry').click();
  await waitPanelReady(page, 3, true);
  const recovered = await snapPanel(page);
  expect(recovered).toMatchObject({ state: 'ready', page: '3', status: '已定位引用 · 第 3 页', quoteCount: 1, active: 'pd-title' });
});
