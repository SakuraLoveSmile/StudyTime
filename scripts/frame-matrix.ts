import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Family { name: string; width: number; query: string; states?: string[]; themes?: ('light' | 'dark')[] }
export interface Manifest {
  tier?: string; title?: string; canvas?: string; families: Family[]; states: string[]; dpr: number; themes: ('light' | 'dark')[];
  annotated?: { width?: number; theme?: string; frames: string[] };
  height?: string; targetDir?: string; inventory?: string; fixture?: string;
}
export interface Frame { family: Family; state: string; theme: 'light' | 'dark'; key: string; file: string }

const manifestSnapshot: Manifest = {
  title: '时习 MVP',
  canvas: 'canvas/reference.html',
  dpr: 2,
  states: [
    'today', 'first-run', 'today-edge', 'import-link', 'import-pdf', 'import-text', 'import-running', 'import-review',
    'import-error', 'library', 'library-empty', 'lesson-read', 'lesson-open', 'lesson-deep', 'lesson-source',
    'lesson-cheat', 'review-question', 'review-answer', 'review-done', 'review-empty',
  ],
  themes: ['light', 'dark'],
  families: [
    { name: 'app-1280', query: 'frame=app&w=1280', width: 1280 },
    { name: 'app-390', query: 'frame=app&w=390', width: 390 },
    { name: 'app-1280-hover', query: 'frame=app&w=1280&hover=1', width: 1280, states: ['today', 'library', 'lesson-read', 'review-answer'] },
    { name: 'app-390-scale125', query: 'frame=app&w=390&scale=1.25', width: 390, states: ['lesson-open', 'review-answer'], themes: ['dark'] },
  ],
  annotated: { width: 1340, theme: 'light', frames: ['new.today', 'new.import-review', 'new.lesson-source', 'new.review-answer'] },
};

const settingsManifestSnapshot: Manifest = {
  tier: 'm',
  title: '时习 P1-04 设置页 · 定稿 B',
  canvas: 'canvas/approved.html',
  dpr: 2,
  states: [
    'settings-default', 'settings-saved', 'settings-error', 'settings-models-fetching',
    'settings-models-loaded', 'settings-models-error', 'settings-reset',
  ],
  themes: ['light', 'dark'],
  families: [
    { name: 'app-1280', query: 'frame=app&w=1280', width: 1280 },
    { name: 'app-390', query: 'frame=app&w=390', width: 390 },
    { name: 'app-390-scale125', query: 'frame=app&w=390&scale=1.25', width: 390, states: ['settings-default'], themes: ['dark'] },
    { name: 'app-1280-dark', query: 'frame=app&w=1280', width: 1280, states: ['settings-theme-dark'], themes: ['dark'] },
  ],
  height: 'full',
  targetDir: 'frames/approved',
  inventory: 'inventory/approved.json',
  fixture: 'fixtures/approved-data.json',
};

export function expectedFrames(manifest: Manifest): Frame[] {
  const list: Frame[] = [];
  for (const family of manifest.families) {
    for (const state of family.states ?? manifest.states) {
      for (const theme of family.themes ?? manifest.themes ?? ['dark', 'light']) {
        list.push({ family, state, theme, key: `${family.name}.${state}`, file: `${family.name}.${state}.${theme}.png` });
      }
    }
  }
  return list;
}

function readManifest(packageDir: string): Manifest {
  const file = join(packageDir, 'frames', 'manifest.js');
  if (!existsSync(file)) throw new Error(`missing ${file}`);
  const text = readFileSync(file, 'utf8');
  const anchor = text.indexOf('FRAMES_MANIFEST');
  if (anchor < 0) throw new Error(`${file}: expected window.FRAMES_MANIFEST = {...}`);
  const json = text.slice(text.indexOf('{', anchor), text.lastIndexOf('}') + 1);
  try {
    return JSON.parse(json) as Manifest;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${file}: the object after window.FRAMES_MANIFEST must be valid JSON (${message})`);
  }
}

export const manifest: Manifest = manifestSnapshot;
export const frames: Frame[] = expectedFrames(manifest);
export const settingsManifest: Manifest = settingsManifestSnapshot;
export const settingsFrames: Frame[] = expectedFrames(settingsManifest);

// Another design package (e.g. a UI work package built on top of P0) uses the same manifest format.
export function framesFrom(packageDir: string): { manifest: Manifest; frames: Frame[] } {
  const other = readManifest(packageDir);
  return { manifest: other, frames: expectedFrames(other) };
}
