import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium, type Browser, type Page } from '@playwright/test';
import { browserSettings, portBase } from '../playwright.config';
import { removeStagedPdf, stagePdfFixture } from './pdf-fixtures';

const { values } = parseArgs({ options: {
  package: { type: 'string' },
  only: { type: 'string' },
} });
if (!values.package) throw new Error('用法：npm run capture:pdf -- --package <设计包目录> [--only <family.state>]');
const packageDir = resolve(values.package);
const implDir = join(packageDir, 'impl');
const evidenceDir = join(implDir, 'evidence');
const hooks = JSON.parse(readFileSync(join(packageDir, 'inventory', 'hooks.json'), 'utf8'));
const dumpScript = join(packageDir, 'tools', 'dump-inventory.js');
if (!existsSync(dumpScript)) throw new Error(`Missing dump tool: ${dumpScript}`);

const port = portBase + 100;
const baseURL = `http://127.0.0.1:${port}`;
const captureDir = mkdtempSync(join(tmpdir(), 'shixi-p108-capture-'));
const captureDb = join(captureDir, 'frames.db');

const FAMILIES = [
  { name: 'app-1280', width: 1280, height: 800 },
  { name: 'app-390', width: 390, height: 844 },
] as const;
const STATES = ['pdf-entry', 'pdf-quoted', 'pdf-other', 'pdf-noquote', 'pdf-loading', 'pdf-error', 'pdf-editerror'] as const;
const THEMES = ['light', 'dark'] as const;
type State = typeof STATES[number];
type Family = typeof FAMILIES[number];
type Theme = typeof THEMES[number];

let server: ChildProcess | undefined;
function stopServer() {
  if (!server?.pid) return;
  try { process.kill(-server.pid, 'SIGTERM'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
  server = undefined;
}
async function ready() {
  try {
    const response = await fetch(`${baseURL}/dev/frames?state=pdf-entry`, { signal: AbortSignal.timeout(2500) });
    return response.ok && /data-testid="sh-app"/.test(await response.text());
  } catch {
    return false;
  }
}
async function startServer() {
  if (await ready()) throw new Error(`Port ${port} already has a dev server; stop it so capture uses its isolated SHIXI_DB`);
  server = spawn('npm', ['run', 'dev', '--', '--hostname', '127.0.0.1', '-p', String(port)], {
    detached: true, stdio: 'ignore',
    env: { ...process.env, SHIXI_DB: captureDb },
  });
  const deadline = Date.now() + 100_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null || server.signalCode) throw new Error('Capture development server exited');
    if (await ready()) return;
    await delay(400);
  }
  throw new Error('Timed out waiting for the capture route');
}

interface ViewportEvidence {
  frame: string;
  family: string;
  state: State;
  theme: Theme;
  viewport: { width: number; height: number; dpr: number };
  root: { x: number; y: number; w: number; h: number };
  main: { x: number; y: number; w: number; h: number } | null;
  nav: { x: number; y: number; w: number; h: number } | null;
  document: { scrollX: number; scrollY: number; scrollMax: number; scrollHeight: number; clientHeight: number; rootTop: number };
  course: { scrollTop: number; scrollMax: number; scrollHeight: number; clientHeight: number } | null;
  trigger: { testid: string; rect: { x: number; y: number; w: number; h: number }; screenTop: number; screenBottom: number; belowViewportBottom: number } | null;
  card: { card: string; rect: { x: number; y: number; w: number; h: number } } | null;
  panel: { state: string | null; page: string | null; rect: { x: number; y: number; w: number; h: number } | null } | null;
  focus: { tag: string; testid: string | null };
  clip: { closed: boolean; frozen: boolean; reason: string; affectedIds: string[] } | null;
  topScreenshot?: string;
  notes: string;
}

async function collectEvidence(page: Page, family: Family, state: State, theme: Theme, filename: string, clipped: { closed: boolean; frozen: boolean; reason: string; affectedIds: string[] } | null): Promise<ViewportEvidence> {
  return page.evaluate(({ filename, familyName, stateName, themeName, width, height, dpr, clipped: clipInfo }) => {
    const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const rectOf = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x * 100) / 100, y: Math.round(r.y * 100) / 100, w: Math.round(r.width * 100) / 100, h: Math.round(r.height * 100) / 100 };
    };
    const root = q('sh-app');
    const main = q('sh-main');
    const nav = q('sh-side');
    const trigger = q('ls-orig-link');
    const card = trigger?.closest<HTMLElement>('[data-testid="ls-card"]') ?? main?.querySelector<HTMLElement>('[data-testid="ls-card"]') ?? null;
    const panel = q('pd-panel');
    const doc = document.scrollingElement ?? document.documentElement;
    const tr = trigger ? trigger.getBoundingClientRect() : null;
    const rootRect = root?.getBoundingClientRect();
    const active = document.activeElement as HTMLElement | null;
    return {
      frame: filename,
      family: familyName,
      state: stateName,
      theme: themeName,
      viewport: { width, height, dpr },
      root: rectOf(root)!,
      main: rectOf(main),
      nav: rectOf(nav),
      document: {
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        scrollMax: Math.max(0, doc.scrollHeight - window.innerHeight),
        scrollHeight: doc.scrollHeight,
        clientHeight: window.innerHeight,
        rootTop: rootRect ? Math.round(rootRect.top * 100) / 100 : 0,
      },
      course: main ? {
        scrollTop: main.scrollTop,
        scrollMax: Math.max(0, main.scrollHeight - main.clientHeight),
        scrollHeight: main.scrollHeight,
        clientHeight: main.clientHeight,
      } : null,
      trigger: trigger && tr ? {
        testid: 'ls-orig-link',
        rect: rectOf(trigger)!,
        screenTop: Math.round(tr.top * 100) / 100,
        screenBottom: Math.round(tr.bottom * 100) / 100,
        belowViewportBottom: Math.round((window.innerHeight - tr.bottom) * 100) / 100,
      } : null,
      card: card ? { card: card.dataset.card ?? '', rect: rectOf(card)! } : null,
      panel: panel ? { state: panel.dataset.state ?? null, page: panel.dataset.page ?? null, rect: rectOf(panel) } : null,
      focus: { tag: active?.tagName ?? '', testid: active?.getAttribute('data-testid') ?? null },
      clip: clipInfo,
      notes: 'Stock dumpInventory coordinates are root-relative; viewport coordinates = raw coordinate + root.top when the document scroller is frozen at a non-zero scroll offset.',
    };
  }, { filename, familyName: family.name, stateName: state, themeName: theme, width: family.width, height: family.height, dpr: browserSettings.deviceScaleFactor, clipped });
}

/** Static camera (§11.1): frames do not draw focus or hover; real focus/selection styling is captured separately for editerror. */
async function leaveStaticCamera(page: Page) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && typeof active.blur === 'function') active.blur();
    window.getSelection()?.removeAllRanges();
    const input = document.querySelector<HTMLInputElement>('[data-testid="pd-page"]');
    if (input) {
      try { input.setSelectionRange(input.value.length, input.value.length); } catch { /* not a text control */ }
    }
  });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function captureFocusEvidence(page: Page, filename: string) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  await page.screenshot({ path: join(evidenceDir, `focus-${filename}`) });
  return page.evaluate((frameFile) => {
    const input = document.querySelector<HTMLInputElement>('[data-testid="pd-page"]');
    const active = document.activeElement as HTMLElement | null;
    const style = input ? getComputedStyle(input) : null;
    const status = document.querySelector<HTMLElement>('[data-testid="pd-status"]');
    return {
      frame: frameFile,
      signOffFrame: false,
      note: 'Separate non-focus/selection runtime capture for §11.1; sign-off frames are captured non-focused with the same value/aria-invalid/red border.',
      active: active?.getAttribute('data-testid') ?? active?.tagName ?? null,
      inputValue: input?.value ?? null,
      ariaInvalid: input?.getAttribute('aria-invalid') ?? null,
      selection: input && active === input ? { start: input.selectionStart, end: input.selectionEnd } : null,
      outline: style ? { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor, offset: style.outlineOffset, borderColor: style.borderColor } : null,
      statusText: (status?.innerText ?? '').trim(),
      statusTone: status?.getAttribute('data-tone') ?? null,
      dotCount: status ? status.querySelectorAll('span').length : 0,
      quoteCount: document.querySelectorAll('[data-testid="pd-quote"]').length,
      paperPage: document.querySelector('[data-testid="pd-paper"]')?.getAttribute('data-page') ?? null,
    };
  }, filename);
}

async function scrollPhoneEntryIntoPlace(page: Page) {
  await page.evaluate(() => {
    const link = document.querySelector<HTMLElement>('[data-testid="ls-orig-link"]');
    if (!link) return;
    const rect = link.getBoundingClientRect();
    const desiredBottom = window.innerHeight - 33;
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const next = Math.max(0, Math.min(max, window.scrollY + rect.bottom - desiredBottom));
    window.scrollTo(0, next);
  });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function captureState(browser: Browser, family: Family, state: State, theme: Theme) {
  const filename = `${family.name}.${state}.${theme}.png`;
  const page = await browser.newPage({
    viewport: { width: family.width, height: family.height },
    deviceScaleFactor: browserSettings.deviceScaleFactor,
    colorScheme: theme,
    reducedMotion: browserSettings.reducedMotion,
  });
  await page.addInitScript(() => { (globalThis as unknown as { __name?: (fn: unknown) => unknown }).__name ??= (fn) => fn; });
  const routeHolder: { release: (() => void) | null } = { release: null };
  try {
    await page.clock.setFixedTime(new Date(2026, 11, 3, 9));
    if (state === 'pdf-loading') {
      await page.route('**/files/*.pdf', async (route) => {
        await new Promise<void>((resolve) => { routeHolder.release = resolve; });
        await route.abort().catch(() => {});
      });
    } else if (state === 'pdf-error') {
      await page.route('**/files/*.pdf', (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' }));
    }
    stagePdfFixture(state === 'pdf-noquote' ? 'aqs-20-noquote.pdf' : 'aqs-20.pdf');
    const response = await page.goto(`${baseURL}/dev/frames?state=pdf-entry`);
    if (!response?.ok()) throw new Error(`${filename}: route returned ${response?.status()}`);
    await page.getByTestId('sh-app').waitFor({ state: 'attached' });
    await page.evaluate(() => document.fonts.ready);
    if (state === 'pdf-entry') {
      if (family.width === 390) await scrollPhoneEntryIntoPlace(page);
    } else {
      if (family.width === 390) await scrollPhoneEntryIntoPlace(page);
      await page.getByTestId('ls-orig-link').click();
      if (state === 'pdf-loading') {
        await page.getByTestId('pd-loading').waitFor({ state: 'visible' });
      } else if (state === 'pdf-error') {
        await page.getByTestId('pd-error').waitFor({ state: 'visible' });
      } else {
        await page.getByTestId('pd-quote').waitFor({ state: 'visible' });
        if (state === 'pdf-quoted') {
          // settled
        } else if (state === 'pdf-other') {
          await page.getByTestId('pd-next').click();
          await page.waitForFunction(() => {
            const panel = document.querySelector('[data-testid="pd-panel"]');
            return panel?.getAttribute('data-state') === 'ready' && panel?.getAttribute('data-page') === '4' && !!document.querySelector('[data-testid="pd-paper"]');
          });
        } else if (state === 'pdf-editerror') {
          const input = page.getByTestId('pd-page');
          await input.fill('21');
          await input.press('Enter');
          await page.waitForFunction(() => document.querySelector('[data-testid="pd-page"]')?.getAttribute('aria-invalid') === 'true');
        }
      }
    }
    if (state === 'pdf-loading') {
      await page.waitForTimeout(80);
    } else {
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      await page.waitForTimeout(60);
    }
    if (family.width === 1280 && state !== 'pdf-entry') {
      await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]');
        if (main) main.scrollTop = 0;
      });
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    }
    let focusEvidence: Record<string, unknown> | null = null;
    if (state === 'pdf-editerror') {
      focusEvidence = await captureFocusEvidence(page, filename);
    }
    await leaveStaticCamera(page);
    const evidenceClip = (() => {
      if (state === 'pdf-entry') {
        const affected = family.width === 390
          ? ['(frame)', 'SH-APP', 'SH-MAIN', 'SH-SIDE', 'LS-* y rows', 'AN-* y rows']
          : ['(frame)', 'SH-APP', 'SH-MAIN', 'SH-SIDE'];
        return {
          closed: true,
          frozen: false,
          reason: family.width === 390
            ? 'Closed PDF lesson scrolls the real document and keeps the intrinsic-height Shell. Target shows a scrolled course cropped under a stationary demo nav; raw root-relative course y values equal document coordinates. Compare with LS-ORIG-LINK constant delta and real absolute screen y (captured here); frame/SH-APP/SH-MAIN/SH-SIDE height rows are the real long course boxes.'
            : 'Closed PDF lesson scrolls the real document and keeps the intrinsic-height Shell; target truncates the camera at 800. Frame and SH-APP/SH-MAIN/SH-SIDE height rows equal the DOM real long course boxes.',
          affectedIds: affected,
        };
      }
      if (family.width === 390) {
        return {
          closed: false,
          frozen: true,
          reason: 'Full overlay freezes the underlying document scroller at the opening anchor. PD-* raw root-relative y = viewport y + root.top because the frozen root origin is negative; underlying course LS/AN raw y are document coordinates with the recorded scroll offset; SH-APP/SH-MAIN/SH-SIDE keep the intrinsic-height frozen boxes.',
          affectedIds: ['SH-APP', 'SH-MAIN', 'SH-SIDE', 'PD-* y rows', 'LS-* y rows', 'AN-* y rows'],
        };
      }
      return null;
    })();
    const screenshotPath = join(implDir, filename);
    await page.screenshot({ path: screenshotPath });
    let inventoryEntry: unknown = null;
    if (theme === 'light') {
      await page.addScriptTag({ path: dumpScript });
      inventoryEntry = await page.evaluate((h) => (window as unknown as { dumpInventory: (hooks: unknown) => unknown }).dumpInventory(h), hooks);
    }
    const evidence = await collectEvidence(page, family, state, theme, filename, evidenceClip);
    if (family.width === 390 && state === 'pdf-entry') {
      const topFile = `evidence/${filename}.top.png`;
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await page.screenshot({ path: join(implDir, topFile) });
      evidence.topScreenshot = topFile;
    }
    return { filename, key: `${family.name}.${state}`, inventoryEntry, evidence, focusEvidence };
  } finally {
    routeHolder.release?.();
    await page.close().catch(() => {});
  }
}

async function captureNoquote(browser: Browser, family: Family, theme: Theme) {
  const filename = `${family.name}.pdf-noquote.${theme}.png`;
  const page = await browser.newPage({
    viewport: { width: family.width, height: family.height },
    deviceScaleFactor: browserSettings.deviceScaleFactor,
    colorScheme: theme,
    reducedMotion: browserSettings.reducedMotion,
  });
  await page.addInitScript(() => { (globalThis as unknown as { __name?: (fn: unknown) => unknown }).__name ??= (fn) => fn; });
  try {
    await page.clock.setFixedTime(new Date(2026, 11, 3, 9));
    stagePdfFixture('aqs-20-noquote.pdf');
    const response = await page.goto(`${baseURL}/dev/frames?state=pdf-entry`);
    if (!response?.ok()) throw new Error(`${filename}: route returned ${response?.status()}`);
    await page.getByTestId('sh-app').waitFor({ state: 'attached' });
    await page.evaluate(() => document.fonts.ready);
    if (family.width === 390) await scrollPhoneEntryIntoPlace(page);
    await page.getByTestId('ls-orig-link').click();
    await page.waitForFunction(() => {
      const panel = document.querySelector('[data-testid="pd-panel"]');
      return panel?.getAttribute('data-state') === 'ready' && panel?.getAttribute('data-page') === '3' && !!document.querySelector('[data-testid="pd-paper"]') && !document.querySelector('[data-testid="pd-quote"]');
    });
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    await page.waitForTimeout(60);
    if (family.width === 1280) {
      await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]');
        if (main) main.scrollTop = 0;
      });
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    }
    await leaveStaticCamera(page);
    const evidenceClip = family.width === 390 ? {
      closed: false,
      frozen: true,
      reason: 'Full overlay freezes the underlying document scroller at the opening anchor. PD-* raw root-relative y = viewport y + root.top because the frozen root origin is negative; underlying course LS/AN raw y are document coordinates with the recorded scroll offset; SH-APP/SH-MAIN/SH-SIDE keep the intrinsic-height frozen boxes.',
      affectedIds: ['SH-APP', 'SH-MAIN', 'SH-SIDE', 'PD-* y rows', 'LS-* y rows', 'AN-* y rows'],
    } : null;
    await page.screenshot({ path: join(implDir, filename) });
    let inventoryEntry: unknown = null;
    if (theme === 'light') {
      await page.addScriptTag({ path: dumpScript });
      inventoryEntry = await page.evaluate((h) => (window as unknown as { dumpInventory: (hooks: unknown) => unknown }).dumpInventory(h), hooks);
    }
    const evidence = await collectEvidence(page, family, 'pdf-noquote' as State, theme, filename, evidenceClip);
    return { filename, key: `${family.name}.pdf-noquote`, inventoryEntry, evidence, focusEvidence: null };
  } finally {
    await page.close().catch(() => {});
  }
}

process.once('exit', stopServer);
process.once('SIGINT', () => process.exit(130));
process.once('SIGTERM', () => process.exit(143));

const started = performance.now();
try {
  mkdirSync(evidenceDir, { recursive: true });
  await startServer();
  const browser = await chromium.launch({ channel: 'chrome', args: ['--force-device-scale-factor=2'] });
  console.log(`Capturing PDF preview frames with system Chrome ${browser.version()}`);
  const inventory: Record<string, unknown> = {};
  const viewportEvidence: Record<string, unknown> = {};
  const focusEvidence: Record<string, unknown> = {};
  try {
    for (const family of FAMILIES) {
      for (const state of STATES) {
        for (const theme of THEMES) {
          if (values.only && !`${family.name}.${state}`.startsWith(values.only)) continue;
          const result = state === 'pdf-noquote'
            ? await captureNoquote(browser, family, theme)
            : await captureState(browser, family, state, theme);
          if (result.inventoryEntry !== null) inventory[result.key] = result.inventoryEntry;
          viewportEvidence[result.filename] = result.evidence;
          if (result.focusEvidence) focusEvidence[result.filename] = result.focusEvidence;
          console.log('captured', result.filename);
        }
      }
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(implDir, 'inventory.json'), `${JSON.stringify(inventory, null, 1)}\n`);
  writeFileSync(join(evidenceDir, 'capture-viewport.json'), `${JSON.stringify(viewportEvidence, null, 1)}\n`);
  writeFileSync(join(evidenceDir, 'focus-editerror.json'), `${JSON.stringify(focusEvidence, null, 1)}\n`);
  writeFileSync(join(evidenceDir, 'capture-environment.json'), `${JSON.stringify({
    capturedAt: new Date().toISOString(),
    browser: 'system Chrome (channel chrome --force-device-scale-factor=2)',
    dpr: browserSettings.deviceScaleFactor,
    reducedMotion: browserSettings.reducedMotion,
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    route: '/dev/frames?state=pdf-entry (dev fixture route; 404 in production; renders production Shell/LessonScreen/PdfPreview with synthetic AQS 20-page PDF staged in isolated data/files)',
    staticCamera: 'pointer moved to (0,0) and focus/selection cleared before every sign-off frame per SPEC §11.1; editerror focus/selection styling is retained in separate non-sign-off evidence/focus-*.png and evidence/focus-editerror.json',
    pdfFixtures: ['aqs-20.pdf', 'aqs-20-noquote.pdf (page 3 text without the citation)'],
    states: STATES,
  }, null, 1)}\n`);
  console.log(`Captured ${Object.keys(viewportEvidence).length} frames in ${((performance.now() - started) / 1000).toFixed(1)}s`);
} finally {
  stopServer();
  removeStagedPdf();
  try { rmSync(captureDir, { recursive: true, force: true }); } catch { /* best effort */ }
}
