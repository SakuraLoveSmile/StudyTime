import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const spec = readFileSync('docs/design/mvp/2026-12-03/SPEC.md', 'utf8')
  .split('### 3.1 Tokens')[1].split('### 3.2 Shared')[0];
const css = readFileSync('src/styles/tokens.css', 'utf8');

function declarations(block: string) {
  return Object.fromEntries([...block.matchAll(/^\s*([\w-]+): ([^;]+);/gm)].map(([, key, value]) => [key, value]));
}

it('matches the light, dark and shared token tables in SPEC §3.1', () => {
  const [palette, shared] = spec.split('Theme-independent tokens:');
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  for (const row of palette.split('\n').filter(line => line.startsWith('| `'))) {
    const [name, day, night] = row.match(/`([^`]+)`/g)!.map(cell => cell.slice(1, -1));
    light[name] = day;
    dark[name] = night;
  }
  for (const row of shared.split('\n').filter(line => line.startsWith('| `'))) {
    const [, names, rule] = row.split('|');
    const keys = [...names.matchAll(/`([^`]+)`/g)].map(match => match[1]);
    if (keys.length === 1) {
      light[keys[0]] = rule.match(/`([^`]+)`/)![1];
      continue;
    }
    const prefix = keys[0].slice(0, keys[0].lastIndexOf('-'));
    const sizes = (rule.split('N = ')[1] ?? rule).match(/\d+(?:px)?/g)!;
    keys.forEach((key, i) => {
      light[i === 0 ? key : prefix + key] = rule.includes('calc(')
        ? rule.match(/`([^`]+)`/)![1].replace('N', sizes[i]) : sizes[i];
    });
  }
  const [defaultCss, darkCss] = css.split('@media (prefers-color-scheme: dark)');
  expect(declarations(defaultCss)).toEqual(light);
  expect(declarations(darkCss)).toEqual(dark);
});
