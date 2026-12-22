// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { defaultHooks, dumpInventory, readHooks, saveInventory, type InventoryEntry } from './capture-page';
import { designDir, frames } from './frame-matrix';

it('expands the manifest to the exact 90 target PNG names', () => {
  expect(frames).toHaveLength(90);
  expect(frames.map(frame => frame.file).sort())
    .toEqual(readdirSync(join(designDir, 'frames/target')).filter(name => name.endsWith('.png')).sort());
});

describe('element inventory', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'shixi-inventory-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('keys one entry per <family>.<state>, exactly like the target inventory', () => {
    const target = JSON.parse(readFileSync(join(designDir, 'inventory/inventory.json'), 'utf8'));
    expect([...new Set(frames.map(frame => frame.key))]).toEqual(Object.keys(target));
  });

  it('hooks SPEC §7.1 test ids under the shell root unless the package has inventory/hooks.json', () => {
    expect(readHooks()).toEqual({ root: '[data-testid="sh-app"]', convention: 'testid-lower' });
    expect(readHooks(designDir)).toEqual(defaultHooks);
    mkdirSync(join(dir, 'inventory'));
    writeFileSync(join(dir, 'inventory/hooks.json'), JSON.stringify({ root: 'main', map: { 'MG-X': '.x' }, noText: ['MG-Y'] }));
    expect(readHooks(dir)).toEqual({ root: 'main', convention: 'testid-lower', map: { 'MG-X': '.x' }, noText: ['MG-Y'] });
  });

  it('replaces the captured entries, keeps the others and orders keys like the manifest', async () => {
    const entry = (height: number): InventoryEntry => ({ frame: '', width: 390, height, scrollW: 390, clientW: 390, overflow: [], els: [] });
    const file = join(dir, 'inventory.json');
    const order = ['app-1280.today', 'app-390.today', 'app-390.library'];
    writeFileSync(file, JSON.stringify({ 'other.state': entry(1), 'app-390.today': entry(1), 'app-1280.today': entry(1) }));
    await saveInventory(file, { 'app-390.library': entry(2), 'app-390.today': entry(2) }, order);
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    expect(Object.keys(saved)).toEqual([...order, 'other.state']);
    expect(Object.values(saved).map(value => (value as InventoryEntry).height)).toEqual([1, 2, 2, 1]);
  });
});

describe('dumpInventory in Chromium', () => {
  let browser: Browser;
  let page: Page;
  beforeAll(async () => {
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 390, height: 300 } });
  }, 60_000);
  afterAll(async () => { await browser?.close(); });

  // The root sits at (12, 8) in the viewport and its height has a fraction, as frame roots often do.
  const shell = `<body style="margin: 8px 0 0 12px; font: 15px/1.6 sans-serif">
    <div data-testid="sh-app" data-screen="today" style="position: relative; width: 360px; height: 400.4px">
      <a data-testid="sh-nav-item" data-target="import" data-current="false"
        style="position: absolute; left: 10px; top: 20px; width: 100px; height: 30px; font-size: 13px; font-weight: 600">导入</a>
    </div>
    <p data-testid="outside">outside the frame</p>
  </body>`;

  it('records the spec IDs under the root in frame coordinates, with font, text and state attributes', async () => {
    await page.setContent(shell);
    const entry = await dumpInventory(page, defaultHooks);
    expect(entry).toMatchObject({ width: 360, height: 401, scrollW: 360, clientW: 360, overflow: [] });
    expect(entry.els).toEqual([
      { id: 'SH-APP', x: 0, y: 0, w: 360, h: 400, fs: '15px', fw: '400', text: '导入', screen: 'today' },
      { id: 'SH-NAV-ITEM', x: 10, y: 20, w: 100, h: 30, fs: '13px', fw: '600', text: '导入', target: 'import', current: 'false' },
    ]);
  });

  it('takes the viewport as the frame while a dialog locks the page scroll', async () => {
    await page.setContent(shell);
    await page.evaluate(() => { document.body.style.overflow = 'hidden'; });
    expect((await dumpInventory(page, defaultHooks)).height).toBe(300);
  });

  it('refuses a root that does not match exactly one element', async () => {
    await page.setContent(shell);
    await expect(dumpInventory(page, { root: '[data-testid="frame-root"]' })).rejects.toThrow('matches 0 elements');
    await expect(dumpInventory(page, { root: '[data-testid]' })).rejects.toThrow('matches 3 elements');
  });

  // The canvas draws a static mock where the app has a native control, showing its current value.
  it('reads a native control as the text it shows, in its ancestors too', async () => {
    await page.setContent(`<body>
      <div data-testid="sh-app">
        <label data-testid="field">移到 <select data-testid="select"><option>Go</option><option selected>Redis</option></select></label>
        <input data-testid="url" value="https://example.com/a">
        <textarea data-testid="text" placeholder="粘贴正文"></textarea>
        <input data-testid="keep" type="checkbox" checked>
      </div>
    </body>`);
    const { els } = await dumpInventory(page, defaultHooks);
    expect(els.map(({ id, text }) => [id, text])).toEqual([
      ['SH-APP', '移到 Redis https://example.com/a 粘贴正文'],
      ['FIELD', '移到 Redis'],
      ['SELECT', 'Redis'],
      ['URL', 'https://example.com/a'],
      ['TEXT', '粘贴正文'],
      ['KEEP', ''],
    ]);
  });

  it('lists what sticks out of the frame as overflow, but not a row that a scroller inside the frame cuts off', async () => {
    await page.setContent(`<body style="margin: 0">
      <div data-testid="sh-app" style="width: 390px">
        <nav style="display: flex; overflow-x: auto">
          <a data-testid="toc" style="flex: none; width: 300px">一</a><a data-testid="toc" style="flex: none; width: 300px">二</a>
        </nav>
        <div data-testid="wide" style="width: 400px">宽</div>
      </div>
    </body>`);
    expect((await dumpInventory(page, defaultHooks)).overflow).toEqual(['wide']);
  });

  // The lesson contents at font scale 1.25: the last row runs past the frame and clips its own count badge.
  it('does not list a badge that its row clips, when the row runs past the frame inside a scroller that fits', async () => {
    await page.setContent(`<body style="margin: 0">
      <div data-testid="sh-app" style="width: 390px">
        <nav style="display: flex; overflow-x: auto">
          <a data-testid="toc" style="flex: none; width: 300px">一</a>
          <a data-testid="toc" style="flex: none; display: flex; overflow: hidden; width: 300px">缓存问题<span style="margin-left: auto">6</span></a>
        </nav>
        <div data-testid="wide" style="width: 400px">宽</div>
      </div>
    </body>`);
    expect((await dumpInventory(page, defaultHooks)).overflow).toEqual(['wide']);
  });
});
