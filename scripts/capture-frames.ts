import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { copyFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium, type Browser, type Page } from '@playwright/test';
import { browserSettings, portBase } from '../playwright.config';
import { capturePage, dumpInventory, readHooks, saveInventory, type Inventory } from './capture-page';
import { encodeBackup, encodeCsv } from '../src/lib/export/format';
import { frames, framesFrom, manifest, settingsFrames, settingsManifest, type Frame } from './frame-matrix';

const { values } = parseArgs({ options: {
  only: { type: 'string' }, 'copy-to': { type: 'string' }, package: { type: 'string' }, 'chrome-system': { type: 'boolean' },
  settings: { type: 'boolean' }, 'dump-inventory': { type: 'string' }, 'inventory-out': { type: 'string' },
  out: { type: 'string' },
} });
const packageDir = values.package && resolve(values.package);
const useSettings = values.settings === true;
if (packageDir && useSettings) throw new Error('--package 与 --settings 不能同时使用');
const source = packageDir ? framesFrom(packageDir) : useSettings ? { manifest: settingsManifest, frames: settingsFrames } : { manifest, frames };
const inventory: Record<string, { height: number }> = packageDir && existsSync(join(packageDir, 'inventory/inventory.json'))
  ? JSON.parse(readFileSync(join(packageDir, 'inventory/inventory.json'), 'utf8'))
  : {};
const port = portBase + 100;
const baseURL = `http://127.0.0.1:${port}`;
const captureDir = mkdtempSync(join(tmpdir(), 'shixi-capture-'));
const captureDb = join(captureDir, 'frames.db');
const output = resolve(values.out ?? 'artifacts/frames');
const copyTo = values['copy-to'] && resolve(values['copy-to']);
const targets = source.frames.filter(frame => frame.key.startsWith(values.only ?? ''));
if (!targets.length) throw new Error(`No frame matches ${values.only}`);
const dumpScript = values['dump-inventory'] && resolve(values['dump-inventory']);
// The element inventory takes one dump per <family>.<state>: geometry does not depend on the theme.
const hooks = { frame: 'app', ...readHooks(packageDir) };
const dumped: Inventory = {};
const inventoryOut = values['inventory-out'] ? resolve(values['inventory-out']) : undefined;
const inventoryFiles = inventoryOut ? [inventoryOut]
  : dumpScript ? [join(copyTo ?? output, 'inventory.json')]
  : [...new Set([output, copyTo ?? output].map(dir => join(dir, 'inventory.json')))];
const exportPackage = source.manifest.states.includes('backup-busy');
const reviewEditPackage = source.manifest.states.includes('fix-list');
const exportStates = new Set(['entry', 'backup-busy', 'backup-done', 'backup-fail', 'csv-busy', 'csv-done', 'csv-fail']);

const managementModalStates = new Set([
  'lesson-delete-card', 'library-move-source', 'library-rename-deck', 'library-delete-source',
  'fix-delete', 'edit-card', 'edit-missing', 'write-card', 'write-failed', 'write-gone', 'source-delete',
]);
const managementMenuStates = new Set(['lesson-card-menu', 'library-source-menu', 'lesson-menu', 'lesson-marked']);
const hoverTargets: Record<string, [selector: string, owner: string]> = {
  today: ['[data-testid="sh-nav-item"][data-target="import"]', 'Shell'],
  library: ['[data-testid="lb-row"]', 'LibraryScreen'],
  results: ['[data-testid="ps-row"]', 'LibraryScreen'],
  'lesson-read': ['[data-testid="ls-card-head"]', 'LessonScreen'],
  'review-answer': ['[data-testid="rv-rate"][data-rating="3"]', 'ReviewScreen'],
  'today-marked': ['[data-testid="fx-notice"]', 'TodayScreen'],
  'lesson-menu': ['[data-testid="fx-menu-edit"]', 'LessonScreen'],
};

async function clearSearchLessonFocus(page: Page) {
  // Search location focuses the target header in the product; frames do not draw focus (SPEC §3).
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('data-testid') === 'ls-card-head',
    { timeout: 1000 },
  ).catch(() => {});
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(20);
}

async function capture(browser: Browser, frame: Frame) {
  const { width, query } = frame.family;
  const params = new URLSearchParams(query);
  const scaleParam = params.get('scale');
  const scale = scaleParam ?? '1';
  const exportState = exportPackage && exportStates.has(frame.state);
  const settingsFrame = frame.state.startsWith('settings-') || exportState;
  const searchLessonFrame = frame.state === 'lesson';
  const page = await browser.newPage({
    viewport: { width, height: exportState ? 900 : width === 1280 ? 800 : 844 }, deviceScaleFactor: source.manifest.dpr,
    colorScheme: frame.theme, reducedMotion: browserSettings.reducedMotion,
  });
  const routeControl: { release: (() => void) | null } = { release: null };
  try {
    await page.clock.setFixedTime(new Date(2026, 11, 3, 9));
    const pageState = exportState ? 'settings-default' : reviewEditPackage ? `fx-${frame.state}` : frame.state;
    const search = new URLSearchParams({ state: pageState, w: String(width) });
    if (scaleParam !== null) search.set('scale', scaleParam);
    const sourceParam = params.get('source');
    if (sourceParam) search.set('source', sourceParam);
    const response = await page.goto(`${baseURL}/dev/frames?${search.toString()}`);
    if (!response?.ok()) throw new Error(`Frame route returned ${response?.status()}`);
    await page.locator('[data-placeholder="Shell"], [data-testid="sh-app"]').waitFor({ state: 'attached' });
    if (settingsFrame) {
      await page.getByTestId('st-page').waitFor({ state: 'visible' });
      if (frame.state === 'settings-theme-dark') {
        await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
      }
      const expectedScale = scaleParam ?? (frame.state === 'settings-saved' ? '1.15' : null);
      if (expectedScale && expectedScale !== '1') {
        await page.waitForFunction(
          (value) => getComputedStyle(document.documentElement).getPropertyValue('--font-scale').trim() === value,
          expectedScale,
        );
      }
      await page.evaluate(() => {
        const side = document.querySelector<HTMLElement>('[data-testid="sh-side"]');
        if (side) side.scrollLeft = 999;
      });
    }
    if (scale !== '1') await page.addStyleTag({ content: `:root { --font-scale: ${scale}; }` });
    await page.evaluate(() => document.fonts.ready);
    if (exportState && frame.state !== 'entry') {
      const kind = frame.state.startsWith('backup') ? 'backup' : 'csv';
      const mode = frame.state.endsWith('-busy') ? 'busy' : frame.state.endsWith('-done') ? 'done' : 'fail';
      const bytes = kind === 'backup'
        ? encodeBackup({ kind: 'backup', snapshot: Buffer.from('SQLite format 3\0'), sources: [], cards: [], reviews: [] })
        : encodeCsv([]);
      const digest = createHash('sha256').update(bytes).digest('hex');
      const headers = {
        'Content-Type': kind === 'backup' ? 'application/zip' : 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${kind === 'backup' ? 'shixi-backup-20261203T090000Z.zip' : 'shixi-anki-20261203T090000Z.csv'}"`,
        'X-Shixi-Bytes': String(bytes.byteLength),
        'X-Shixi-SHA256': digest,
        'Cache-Control': 'private, no-store, no-transform',
        'X-Content-Type-Options': 'nosniff',
      };
      await page.route('**/api/exports/**', async (route) => {
        if (mode === 'busy') {
          await new Promise<void>((resolve) => { routeControl.release = resolve; });
          try { await route.abort(); } catch { /* page closed */ }
          return;
        }
        if (mode === 'fail') {
          await route.fulfill({ status: 500, json: { code: 'EXPORT_FAILED' } });
          return;
        }
        await route.fulfill({ status: 200, headers, body: bytes });
      });
      await page.getByTestId(kind === 'backup' ? 'ex-backup' : 'ex-anki').click();
      const expectedTitle = mode === 'busy' ? '正在导出…' : mode === 'done' ? '导出完成' : '导出失败';
      await page.waitForFunction(
        (title) => (document.querySelector('[data-testid="ex-status"]')?.textContent ?? '').includes(title as string),
        expectedTitle,
      );
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.mouse.move(width - 1, 1);
      await page.waitForTimeout(30);
    }
    if (packageDir) {
      await page.evaluate(() => document.querySelector('[data-testid="sh-app"]')?.setAttribute('data-frame', 'app'));
    }
    if (params.has('hover')) {
      const [selector, owner] = hoverTargets[frame.state];
      const target = page.locator(selector).first();
      // Each owner is gradually replaced by its UI WP. A real screen must have its hover target.
      if (await target.count() || !(await page.locator(`[data-placeholder="${owner}"]`).count())) await target.hover();
    }
    const path = join(output, frame.file);
    // Dialog frames lock the page scroll, so they are compared at viewport size.
    if (frame.state.startsWith('import-edit') || managementModalStates.has(frame.state)) {
      // Wait for hydration/focus, then drop focus for the shot only; frames do not draw focus (SPEC §3).
      if (frame.state.startsWith('import-edit') || frame.state.startsWith('edit-') || frame.state.startsWith('write-')) await page.getByTestId('ed-dialog').waitFor({ state: 'visible' });
      else await page.locator('[role="dialog"]').waitFor({ state: 'visible' });
      await page.waitForTimeout(50);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.waitForTimeout(20);
      await page.screenshot({ path });
    } else if (values['chrome-system'] && !settingsFrame) {
      // Match the design tool's force-DPR rendering and integer content height. The app's 1.5px
      // border can leave a fractional root box; the package inventory is the frame-height authority.
      const height = inventory[frame.key]?.height ?? await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(50);
      if (managementMenuStates.has(frame.state)) {
        await page.locator('[data-testid="mg-card-menu"], [data-testid="mg-source-menu"]').waitFor({ state: 'visible' });
        await page.waitForTimeout(150);
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.waitForTimeout(30);
      }
      if (searchLessonFrame) await clearSearchLessonFocus(page);
      await page.screenshot({ path });
    } else {
      if (searchLessonFrame) await clearSearchLessonFocus(page);
      await capturePage(page, path);
    }
    if (copyTo && copyTo !== output) await copyFile(path, join(copyTo, frame.file));
    dumped[frame.key] ??= await dumpInventory(page, hooks, dumpScript);
  } finally {
    if (routeControl.release) (routeControl.release as () => void)();
    await page.evaluate(() => document.querySelector('[data-testid="sh-app"]')?.removeAttribute('data-frame')).catch(() => {});
    await page.close();
  }
}

// Saved after a failed run too, like the PNGs already written. --copy-to gets the same entries.
async function saveInventories() {
  if (!Object.keys(dumped).length) return;
  const order = [...new Set(source.frames.map(frame => frame.key))];
  for (const file of inventoryFiles) {
    await mkdir(resolve(file, '..'), { recursive: true });
    await saveInventory(file, dumped, order);
  }
  console.log(`Saved the element inventory of ${Object.keys(dumped).length} states to ${inventoryFiles.join(', ')}`);
}

async function ready() {
  try {
    const response = await fetch(`${baseURL}/dev/frames?state=today`, { signal: AbortSignal.timeout(2500) });
    return response.ok && /data-(?:placeholder="Shell"|testid="sh-app")/.test(await response.text());
  } catch {
    return false;
  }
}

let server: ChildProcess | undefined;
function stopServer() {
  if (!server?.pid) return;
  try { process.kill(-server.pid, 'SIGTERM'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
  server = undefined;
}

async function startServer() {
  if (await ready()) {
    throw new Error(`Port ${port} already has a dev server; stop it so capture uses its isolated SHIXI_DB`);
  }
  server = spawn('npm', ['run', 'dev', '--', '--hostname', '127.0.0.1', '-p', String(port)], {
    detached: true, stdio: 'inherit',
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

process.once('exit', stopServer);
process.once('SIGINT', () => process.exit(130));
process.once('SIGTERM', () => process.exit(143));
const start = performance.now();
try {
  await startServer();
  await mkdir(output, { recursive: true });
  if (copyTo) await mkdir(copyTo, { recursive: true });
  const browser = await chromium.launch(values['chrome-system']
    // The design tool renders with --force-device-scale-factor=2; Playwright's plain CDP DPR alone
    // collapses 1.5px borders to 1px, which changes the import form's dashed-border period.
    ? { channel: 'chrome', args: ['--force-device-scale-factor=2'] }
    : undefined);
  console.log(`Capturing ${targets.length} frames with ${values['chrome-system'] ? 'system Chrome' : 'bundled Chromium'} ${browser.version()}`);
  let primaryError: unknown;
  try {
    for (const frame of targets) await capture(browser, frame);
  } catch (error) {
    primaryError = error;
  }
  try {
    await browser.close();
  } catch (error) {
    primaryError ??= error;
  }
  try {
    await saveInventories();
  } catch (error) {
    primaryError ??= error;
  }
  if (primaryError) throw primaryError;
  console.log(`Captured ${targets.length} frames in ${((performance.now() - start) / 1000).toFixed(1)}s`);
} finally {
  stopServer();
  try { rmSync(captureDir, { recursive: true, force: true }); } catch { /* best effort */ }
}
