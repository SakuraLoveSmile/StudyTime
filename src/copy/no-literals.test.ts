import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('S-29 component and route files contain no CJK characters', () => {
  const violations: string[] = [];
  for (const root of ['src/app', 'src/components']) {
    for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(file)) continue;
      const path = join(root, file);
      const lines = readFileSync(path, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(line)) {
          violations.push(`${path}:${i + 1}`);
        }
      });
    }
  }
  expect(violations).toEqual([]);
});
