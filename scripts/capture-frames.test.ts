// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { defaultHooks, dumpInventory, readHooks, saveInventory, type InventoryEntry } from './capture-page';
import {
  capturePageState, frames, isReviewEditPackage, manifest, reviewEditFrames, reviewEditManifestSnapshot,
  settingsFrames, REVIEW_EDIT_HOVER_TARGETS, REVIEW_EDIT_MANAGEMENT_MODAL_STATES, REVIEW_EDIT_MANAGEMENT_MENU_STATES,
} from './frame-matrix';

const expectedInventoryKeys = [
  'app-1280.today', 'app-1280.first-run', 'app-1280.today-edge', 'app-1280.import-link', 'app-1280.import-pdf',
  'app-1280.import-text', 'app-1280.import-running', 'app-1280.import-review', 'app-1280.import-error',
  'app-1280.library', 'app-1280.library-empty', 'app-1280.lesson-read', 'app-1280.lesson-open', 'app-1280.lesson-deep',
  'app-1280.lesson-source', 'app-1280.lesson-cheat', 'app-1280.review-question', 'app-1280.review-answer',
  'app-1280.review-done', 'app-1280.review-empty', 'app-390.today', 'app-390.first-run', 'app-390.today-edge',
  'app-390.import-link', 'app-390.import-pdf', 'app-390.import-text', 'app-390.import-running', 'app-390.import-review',
  'app-390.import-error', 'app-390.library', 'app-390.library-empty', 'app-390.lesson-read', 'app-390.lesson-open',
  'app-390.lesson-deep', 'app-390.lesson-source', 'app-390.lesson-cheat', 'app-390.review-question',
  'app-390.review-answer', 'app-390.review-done', 'app-390.review-empty', 'app-1280-hover.today',
  'app-1280-hover.library', 'app-1280-hover.lesson-read', 'app-1280-hover.review-answer',
  'app-390-scale125.lesson-open', 'app-390-scale125.review-answer',
];

const expectedFiles = [
  'app-1280-hover.lesson-read.dark.png',
  'app-1280-hover.lesson-read.light.png',
  'app-1280-hover.library.dark.png',
  'app-1280-hover.library.light.png',
  'app-1280-hover.review-answer.dark.png',
  'app-1280-hover.review-answer.light.png',
  'app-1280-hover.today.dark.png',
  'app-1280-hover.today.light.png',
  'app-1280.first-run.dark.png',
  'app-1280.first-run.light.png',
  'app-1280.import-error.dark.png',
  'app-1280.import-error.light.png',
  'app-1280.import-link.dark.png',
  'app-1280.import-link.light.png',
  'app-1280.import-pdf.dark.png',
  'app-1280.import-pdf.light.png',
  'app-1280.import-review.dark.png',
  'app-1280.import-review.light.png',
  'app-1280.import-running.dark.png',
  'app-1280.import-running.light.png',
  'app-1280.import-text.dark.png',
  'app-1280.import-text.light.png',
  'app-1280.lesson-cheat.dark.png',
  'app-1280.lesson-cheat.light.png',
  'app-1280.lesson-deep.dark.png',
  'app-1280.lesson-deep.light.png',
  'app-1280.lesson-open.dark.png',
  'app-1280.lesson-open.light.png',
  'app-1280.lesson-read.dark.png',
  'app-1280.lesson-read.light.png',
  'app-1280.lesson-source.dark.png',
  'app-1280.lesson-source.light.png',
  'app-1280.library-empty.dark.png',
  'app-1280.library-empty.light.png',
  'app-1280.library.dark.png',
  'app-1280.library.light.png',
  'app-1280.review-answer.dark.png',
  'app-1280.review-answer.light.png',
  'app-1280.review-done.dark.png',
  'app-1280.review-done.light.png',
  'app-1280.review-empty.dark.png',
  'app-1280.review-empty.light.png',
  'app-1280.review-question.dark.png',
  'app-1280.review-question.light.png',
  'app-1280.today-edge.dark.png',
  'app-1280.today-edge.light.png',
  'app-1280.today.dark.png',
  'app-1280.today.light.png',
  'app-390-scale125.lesson-open.dark.png',
  'app-390-scale125.review-answer.dark.png',
  'app-390.first-run.dark.png',
  'app-390.first-run.light.png',
  'app-390.import-error.dark.png',
  'app-390.import-error.light.png',
  'app-390.import-link.dark.png',
  'app-390.import-link.light.png',
  'app-390.import-pdf.dark.png',
  'app-390.import-pdf.light.png',
  'app-390.import-review.dark.png',
  'app-390.import-review.light.png',
  'app-390.import-running.dark.png',
  'app-390.import-running.light.png',
  'app-390.import-text.dark.png',
  'app-390.import-text.light.png',
  'app-390.lesson-cheat.dark.png',
  'app-390.lesson-cheat.light.png',
  'app-390.lesson-deep.dark.png',
  'app-390.lesson-deep.light.png',
  'app-390.lesson-open.dark.png',
  'app-390.lesson-open.light.png',
  'app-390.lesson-read.dark.png',
  'app-390.lesson-read.light.png',
  'app-390.lesson-source.dark.png',
  'app-390.lesson-source.light.png',
  'app-390.library-empty.dark.png',
  'app-390.library-empty.light.png',
  'app-390.library.dark.png',
  'app-390.library.light.png',
  'app-390.review-answer.dark.png',
  'app-390.review-answer.light.png',
  'app-390.review-done.dark.png',
  'app-390.review-done.light.png',
  'app-390.review-empty.dark.png',
  'app-390.review-empty.light.png',
  'app-390.review-question.dark.png',
  'app-390.review-question.light.png',
  'app-390.today-edge.dark.png',
  'app-390.today-edge.light.png',
  'app-390.today.dark.png',
  'app-390.today.light.png',
];

it('expands the manifest to the exact 90 target PNG names', () => {
  expect(frames).toHaveLength(90);
  expect(frames.map(frame => frame.file).sort()).toEqual(expectedFiles);
});
const expectedSettingsFiles = [
  'app-1280-dark.settings-theme-dark.dark.png',
  'app-1280.settings-default.dark.png',
  'app-1280.settings-default.light.png',
  'app-1280.settings-error.dark.png',
  'app-1280.settings-error.light.png',
  'app-1280.settings-models-error.dark.png',
  'app-1280.settings-models-error.light.png',
  'app-1280.settings-models-fetching.dark.png',
  'app-1280.settings-models-fetching.light.png',
  'app-1280.settings-models-loaded.dark.png',
  'app-1280.settings-models-loaded.light.png',
  'app-1280.settings-reset.dark.png',
  'app-1280.settings-reset.light.png',
  'app-1280.settings-saved.dark.png',
  'app-1280.settings-saved.light.png',
  'app-390-scale125.settings-default.dark.png',
  'app-390.settings-default.dark.png',
  'app-390.settings-default.light.png',
  'app-390.settings-error.dark.png',
  'app-390.settings-error.light.png',
  'app-390.settings-models-error.dark.png',
  'app-390.settings-models-error.light.png',
  'app-390.settings-models-fetching.dark.png',
  'app-390.settings-models-fetching.light.png',
  'app-390.settings-models-loaded.dark.png',
  'app-390.settings-models-loaded.light.png',
  'app-390.settings-reset.dark.png',
  'app-390.settings-reset.light.png',
  'app-390.settings-saved.dark.png',
  'app-390.settings-saved.light.png',
];

it('expands the repo-owned P1-04 settings matrix to the exact 30 frame names', () => {
  expect(settingsFrames).toHaveLength(30);
  expect(settingsFrames.map(frame => frame.file).sort()).toEqual(expectedSettingsFiles);
  expect(settingsFrames.every(frame => frame.family.width === 1280 || frame.family.query.includes('w=390'))).toBe(true);
});

describe('element inventory', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'shixi-inventory-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('keys one entry per <family>.<state> in manifest order', () => {
    expect([...new Set(frames.map(frame => frame.key))]).toEqual(expectedInventoryKeys);
  });

  it('hooks SPEC §7.1 test ids under the shell root unless the package has inventory/hooks.json', () => {
    expect(readHooks()).toEqual({ root: '[data-testid="sh-app"]', convention: 'testid-lower' });
    expect(readHooks(dir)).toEqual(defaultHooks);
    mkdirSync(join(dir, 'inventory'));
    writeFileSync(join(dir, 'inventory/hooks.json'), JSON.stringify({ root: 'main', map: { 'MG-X': '.x' }, noText: ['MG-Y'] }));
    expect(readHooks(dir)).toEqual({ root: 'main', map: { 'MG-X': '.x' }, noText: ['MG-Y'] });
    writeFileSync(join(dir, 'inventory/hooks.json'), JSON.stringify({ noText: ['MG-Y'] }));
    expect(readHooks(dir)).toEqual({ noText: ['MG-Y'] });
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

  it('refuses to overwrite a damaged inventory file', async () => {
    const file = join(dir, 'inventory.json');
    writeFileSync(file, '{not json');
    await expect(saveInventory(file, {}, [])).rejects.toThrow('Cannot read existing inventory');
    expect(readFileSync(file, 'utf8')).toBe('{not json');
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

  it('leaves hooks without a root to the script document.body default', async () => {
    await page.setContent('<body><div data-testid="frame-root" style="width: 200px; height: 100px">x</div></body>');
    const entry = await dumpInventory(page, {});
    expect(entry.els.some(el => el.id === 'FRAME-ROOT')).toBe(true);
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


it('expands the P2-09 review-edit matrix to 116 frames and 80 inventory keys', () => {
  expect(reviewEditManifestSnapshot.states).toHaveLength(34);
  expect(reviewEditFrames).toHaveLength(116);
  expect(new Set(reviewEditFrames.map((frame) => frame.key)).size).toBe(80);
  expect(reviewEditFrames.filter((frame) => frame.family.name === 'app-1280-hover').map((frame) => frame.state))
    .toEqual(['today-marked', 'today-marked', 'lesson-menu', 'lesson-menu']);
  expect(reviewEditFrames.filter((frame) => frame.family.name === 'app-390-scale125')).toHaveLength(10);
  expect(reviewEditFrames.some((frame) => frame.file === 'app-390-scale125.write-gone.dark.png')).toBe(true);
});

it('recognises the review-edit package and its capture mappings', () => {
  expect(isReviewEditPackage(reviewEditManifestSnapshot)).toBe(true);
  expect(isReviewEditPackage(manifest)).toBe(false);
  expect(capturePageState(reviewEditManifestSnapshot, 'fix-list')).toBe('fx-fix-list');
  expect(capturePageState(manifest, 'today')).toBe('today');
  expect(REVIEW_EDIT_HOVER_TARGETS).toEqual({
    'today-marked': ['[data-testid="fx-notice"]', 'TodayScreen'],
    'lesson-menu': ['[data-testid="fx-menu-edit"]', 'LessonScreen'],
  });
  expect([...REVIEW_EDIT_MANAGEMENT_MODAL_STATES]).toEqual([
    'fix-delete', 'edit-card', 'edit-missing', 'write-card', 'write-failed', 'write-gone', 'source-delete',
  ]);
  expect([...REVIEW_EDIT_MANAGEMENT_MENU_STATES]).toEqual(['lesson-menu', 'lesson-marked']);
});
