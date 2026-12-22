import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium, type Browser } from '@playwright/test';
import { browserSettings, portBase } from '../playwright.config';
import { capturePage, dumpInventory, readHooks, saveInventory, type Inventory } from './capture-page';
import { frames, framesFrom, manifest, type Frame } from './frame-matrix';

const { values } = parseArgs({ options: { only: { type: 'string' }, 'copy-to': { type: 'string' }, package: { type: 'string' }, 'chrome-system': { type: 'boolean' } } });
const packageDir = values.package && resolve(values.package);
const source = packageDir ? framesFrom(packageDir) : { manifest, frames };
const inventory: Record<string, { height: number }> = packageDir && existsSync(join(packageDir, 'inventory/inventory.json'))
  ? JSON.parse(readFileSync(join(packageDir, 'inventory/inventory.json'), 'utf8'))
  : {};
// The element inventory takes one dump per <family>.<state>: geometry does not depend on the theme.
const hooks = readHooks(packageDir);
const dumped: Inventory = {};
const port = portBase + 100;
const baseURL = `http://127.0.0.1:${port}`;
const output = resolve('artifacts/frames');
const copyTo = values['copy-to'] && resolve(values['copy-to']);
const targets = source.frames.filter(frame => frame.key.startsWith(values.only ?? ''));
if (!targets.length) throw new Error(`No frame matches ${values.only}`);

const hoverTargets: Record<string, [selector: string, owner: string]> = {
  today: ['[data-testid="sh-nav-item"][data-target="import"]', 'Shell'],
  library: ['[data-testid="lb-row"]', 'LibraryScreen'],
  'lesson-read': ['[data-testid="ls-card-head"]', 'LessonScreen'],
  'review-answer': ['[data-testid="rv-rate"][data-rating="3"]', 'ReviewScreen'],
};

async function capture(browser: Browser, frame: Frame) {
  const { width, query } = frame.family;
  const params = new URLSearchParams(query);
  const scale = params.get('scale') ?? '1';
  const page = await browser.newPage({
    viewport: { width, height: width === 1280 ? 800 : 844 }, deviceScaleFactor: source.manifest.dpr,
    colorScheme: frame.theme, reducedMotion: browserSettings.reducedMotion,
  });
  try {
    await page.clock.setFixedTime(new Date(2026, 11, 3, 9));
    const response = await page.goto(`${baseURL}/dev/frames?state=${frame.state}&w=${width}&scale=${scale}`);
    if (!response?.ok()) throw new Error(`Frame route returned ${response?.status()}`);
    await page.locator('[data-placeholder="Shell"], [data-testid="sh-app"]').waitFor({ state: 'attached' });
    if (scale !== '1') await page.addStyleTag({ content: `:root { --font-scale: ${scale}; }` });
    await page.evaluate(() => document.fonts.ready);
    if (params.has('hover')) {
      const [selector, owner] = hoverTargets[frame.state];
      const target = page.locator(selector).first();
      // Each owner is gradually replaced by its UI WP. A real screen must have its hover target.
      if (await target.count() || !(await page.locator(`[data-placeholder="${owner}"]`).count())) await target.hover();
    }
    const path = join(output, frame.file);
    // The draft-edit dialog locks the page scroll, so its frames are compared at viewport size.
    if (frame.state.startsWith('import-edit')) {
      // Wait for hydration/focus, then drop focus for the shot only; frames do not draw focus (SPEC §3).
      await page.getByTestId('ed-dialog').waitFor({ state: 'visible' });
      await page.waitForTimeout(50);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.waitForTimeout(20);
      await page.screenshot({ path });
    } else if (values['chrome-system']) {
      // Match the design tool's force-DPR rendering and integer content height. The app's 1.5px
      // border can leave a fractional root box; the package inventory is the frame-height authority.
      const height = inventory[frame.key]?.height ?? await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(50);
      await page.screenshot({ path });
    } else await capturePage(page, path);
    dumped[frame.key] ??= await dumpInventory(page, hooks);
    if (copyTo && copyTo !== output) await copyFile(path, join(copyTo, frame.file));
  } finally {
    await page.close();
  }
}

// Saved after a failed run too, like the PNGs already written. --copy-to gets the same entries.
async function saveInventories() {
  if (!Object.keys(dumped).length) return;
  const order = [...new Set(source.frames.map(frame => frame.key))];
  const files = [...new Set([output, copyTo || output])].map(dir => join(dir, 'inventory.json'));
  for (const file of files) await saveInventory(file, dumped, order);
  console.log(`Saved the element inventory of ${Object.keys(dumped).length} states to ${files.join(', ')}`);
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
    const lock = '.next/dev/lock';
    if (!existsSync(lock) || JSON.parse(readFileSync(lock, 'utf8')).port !== port) {
      throw new Error(`Port ${port} belongs to another checkout`);
    }
    return;
  }
  server = spawn('npm', ['run', 'dev', '--', '--hostname', '127.0.0.1', '-p', String(port)], {
    detached: true, stdio: 'inherit',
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
  try {
    for (const frame of targets) await capture(browser, frame);
  } finally {
    await browser.close();
    await saveInventories();
  }
  console.log(`Captured ${targets.length} frames in ${((performance.now() - start) / 1000).toFixed(1)}s`);
} finally {
  stopServer();
}
