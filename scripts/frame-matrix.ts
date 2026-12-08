import { readManifest, expectedFrames } from '../docs/design/mvp/2026-12-03/tools/render-targets.mjs';
import { resolve } from 'node:path';

export const designDir = resolve('docs/design/mvp/2026-12-03');

interface Family { name: string; width: number; query: string; states?: string[]; themes?: ('light' | 'dark')[] }
interface Manifest { families: Family[]; states: string[]; dpr: number; themes: ('light' | 'dark')[] }
export interface Frame { family: Family; state: string; theme: 'light' | 'dark'; key: string; file: string }

// Share the design package's manifest reader and expansion rules with its reference renderer.
export const manifest: Manifest = readManifest(designDir);
export const frames: Frame[] = expectedFrames(manifest);

// Another design package (e.g. a UI work package built on top of P0) uses the same manifest format.
export function framesFrom(packageDir: string): { manifest: Manifest; frames: Frame[] } {
  const other: Manifest = readManifest(packageDir);
  return { manifest: other, frames: expectedFrames(other) };
}
