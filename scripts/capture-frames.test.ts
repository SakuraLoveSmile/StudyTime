import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { designDir, frames } from './frame-matrix';

it('expands the manifest to the exact 90 target PNG names', () => {
  expect(frames).toHaveLength(90);
  expect(frames.map(frame => frame.file).sort())
    .toEqual(readdirSync(join(designDir, 'frames/target')).filter(name => name.endsWith('.png')).sort());
});
