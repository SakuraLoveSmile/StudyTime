import { existsSync, readFileSync } from 'node:fs';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

export async function capturePage(page: Page, path: string) {
  const root = page.locator('html');
  // Full-page screenshots use integer scroll metrics. The root's bounding box
  // retains the last fraction of a CSS pixel and Playwright rounds it outward.
  const losesBottom = await root.evaluate(element =>
    element.getBoundingClientRect().height > element.scrollHeight &&
    element.scrollWidth <= element.clientWidth,
  );
  if (losesBottom) return root.screenshot({ path });
  return page.screenshot({ path, fullPage: true });
}

// Element inventory for the ui-design-handoff skill's element-level comparison (tools/compare-inventory.mjs
// in a design package). dump-inventory.js is the skill's in-page script, kept byte-identical to the skill's copy.
const dumpScript = fileURLToPath(new URL('./dump-inventory.js', import.meta.url));

export interface InventoryHooks {
  root?: string;
  convention?: 'testid-lower' | 'data-spec' | 'none';
  map?: Record<string, string>;
  [key: string]: unknown;
}
export interface InventoryElement {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fs: string;
  fw: string;
  text: string;
  [state: string]: string | number;
}
export interface InventoryEntry {
  frame: string;
  width: number;
  height: number;
  scrollW: number;
  clientW: number;
  overflow: string[];
  els: InventoryElement[];
}
export type Inventory = Record<string, InventoryEntry>;
type DumpWindow = { dumpInventory(hooks: InventoryHooks): InventoryEntry };

// SPEC §7.1: every spec ID is its data-testid in lower case. SH-APP's box is the whole frame, like the
// canvas's .pd frame, so the boxes come out in frame coordinates.
export const defaultHooks: InventoryHooks = { root: '[data-testid="sh-app"]', convention: 'testid-lower' };

// A design package that has an inventory/hooks.json states its own hooks.
export function readHooks(packageDir?: string): InventoryHooks {
  const file = packageDir && join(packageDir, 'inventory/hooks.json');
  return file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as InventoryHooks : defaultHooks;
}

// The dump's own rules: native controls count as the text they show, a row that a scroller cut off is not
// overflow, and while a dialog locks the page scroll the frame height is the viewport's, like the modal PNG.
export async function dumpInventory(page: Page, hooks: InventoryHooks, script: string = dumpScript): Promise<InventoryEntry> {
  // The dump refuses such a root too; checking here fails before anything is loaded into the page.
  if (hooks.root) {
    const roots = await page.evaluate(selector => document.querySelectorAll(selector).length, hooks.root);
    if (roots !== 1) throw new Error(`Inventory root ${hooks.root} matches ${roots} elements, not exactly one`);
  }
  await page.addScriptTag({ path: script });
  return page.evaluate(h => (window as unknown as DumpWindow).dumpInventory(h), hooks);
}

// A capture replaces the entries it dumped and keeps the others, like the PNGs next to it.
// Keys follow the manifest's frame order; keys it does not list stay after them.
export function mergeInventory(previous: Inventory, entries: Inventory, order: string[]): Inventory {
  const all = { ...previous, ...entries };
  const keys = new Set([...order.filter(key => Object.hasOwn(all, key)), ...Object.keys(all)]);
  return Object.fromEntries([...keys].map(key => [key, all[key]]));
}

export async function saveInventory(file: string, entries: Inventory, order: string[]) {
  let previous: Inventory = {};
  if (existsSync(file)) {
    try {
      const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('not a JSON object');
      previous = parsed as Inventory;
    } catch (error) {
      throw new Error(`Cannot read existing inventory ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(temp, `${JSON.stringify(mergeInventory(previous, entries, order), null, 1)}\n`);
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}
