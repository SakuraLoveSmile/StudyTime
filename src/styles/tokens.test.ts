import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const p0Light = {
  '--sx-bg': '#fbfbfd',
  '--sx-panel': '#ffffff',
  '--sx-soft': '#f1f2f8',
  '--sx-ink': '#151826',
  '--sx-mute': '#5b6180',
  '--sx-line': '#e2e4ee',
  '--sx-accent': '#3341c2',
  '--sx-accent-soft': '#e9ebfb',
  '--sx-on-accent': '#ffffff',
  '--sx-hl': '#ffe24d',
  '--sx-good': '#1b7f53',
  '--sx-warn': '#a8530a',
  '--sx-bad': '#b93a12',
  '--sx-log-bg': '#141729',
  '--sx-log-ink': '#d9dcf2',
  '--sx-log-key': '#8f9bff',
  '--sx-log-ok': '#62d6a0',
  '--sx-log-run': '#ffd95a',
  '--sx-log-err': '#ff8e6b',
  '--sx-log-dim': '#7d84a8',
  '--sx-shadow-nav': '0 1px 2px rgba(21,24,38,.08)',
  '--sx-shadow-card': '0 18px 36px -30px rgba(31,42,107,.55)',
  'color-scheme': 'light',
} as const;

const p0Dark = {
  '--sx-bg': '#0e1020',
  '--sx-panel': '#151a2e',
  '--sx-soft': '#1c2139',
  '--sx-ink': '#e8eaf6',
  '--sx-mute': '#9ca2c2',
  '--sx-line': '#2a2f4b',
  '--sx-accent': '#909aff',
  '--sx-accent-soft': '#232a52',
  '--sx-on-accent': '#151a2e',
  '--sx-hl': '#8a7414',
  '--sx-good': '#55d39b',
  '--sx-warn': '#f2a65e',
  '--sx-bad': '#ff8e6b',
  '--sx-log-bg': '#0a0c18',
  '--sx-log-ink': '#d9dcf2',
  '--sx-log-key': '#8f9bff',
  '--sx-log-ok': '#62d6a0',
  '--sx-log-run': '#ffd95a',
  '--sx-log-err': '#ff8e6b',
  '--sx-log-dim': '#7d84a8',
  '--sx-shadow-nav': '0 1px 2px rgba(0,0,0,.4)',
  '--sx-shadow-card': '0 18px 36px -30px rgba(0,0,0,.9)',
  'color-scheme': 'dark',
} as const;

const p0Shared = {
  '--font-scale': '1',
  '--sx-font-sans': '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",system-ui,sans-serif',
  '--sx-font-serif': '"Songti SC","STSong","Noto Serif SC",serif',
  '--sx-font-mono': '"SF Mono",Menlo,Consolas,monospace',
  '--sx-text-xs': 'calc(12px * var(--font-scale))',
  '--sx-text-sm': 'calc(13px * var(--font-scale))',
  '--sx-text-md': 'calc(14px * var(--font-scale))',
  '--sx-text-base': 'calc(15px * var(--font-scale))',
  '--sx-text-lg': 'calc(16px * var(--font-scale))',
  '--sx-text-xl': 'calc(22px * var(--font-scale))',
  '--sx-text-num': 'calc(34px * var(--font-scale))',
  '--sx-radius-sm': '7px',
  '--sx-radius-md': '10px',
  '--sx-radius-lg': '12px',
  '--sx-radius-xl': '16px',
  '--sx-radius-pill': '999px',
} as const;

const stLight = {
  '--sx-st-paper': '#ffffff',
  '--sx-st-rail': '#f5f6fc',
  '--sx-st-ink': '#171c39',
  '--sx-st-sub': '#5a6380',
  '--sx-st-edge': '#e3e6f0',
  '--sx-st-accent': '#3948bf',
  '--sx-st-wash': '#e9ecff',
  '--sx-st-ok': '#217557',
  '--sx-st-bad': '#b93a21',
  '--sx-st-shadow': 'rgba(32,37,85,.09)',
} as const;

const stDark = {
  '--sx-st-paper': '#11152a',
  '--sx-st-rail': '#181d36',
  '--sx-st-ink': '#f1f3ff',
  '--sx-st-sub': '#aab3d3',
  '--sx-st-edge': '#303856',
  '--sx-st-accent': '#b4beff',
  '--sx-st-wash': '#293566',
  '--sx-st-ok': '#7ddabb',
  '--sx-st-bad': '#ffa68e',
  '--sx-st-shadow': '#0004',
} as const;

const stFixed = {
  '--sx-st-day-sky-start': '#b6cef9',
  '--sx-st-day-sky-end': '#f4e9ee',
  '--sx-st-day-halo': '#fff4d6',
  '--sx-st-day-far': '#a7b8e5',
  '--sx-st-day-mid': '#748dca',
  '--sx-st-day-near': '#4a61ac',
  '--sx-st-day-front': '#334988',
  '--sx-st-day-sun': '#ffdf94',
  '--sx-st-day-glow': '#fff4cc',
  '--sx-st-night-sky-start': '#171d4a',
  '--sx-st-night-sky-end': '#494b91',
  '--sx-st-night-halo': '#ab94ce',
  '--sx-st-night-far': '#6165a5',
  '--sx-st-night-mid': '#414885',
  '--sx-st-night-near': '#283467',
  '--sx-st-night-front': '#141e4d',
  '--sx-st-night-moon': '#fff8da',
  '--sx-st-night-glow': '#fff4c95e',
  '--sx-st-star': '#ffffff',
  '--sx-st-star-dim': '#fff8',
  '--sx-st-star-soft': '#fff9',
} as const;

const css = readFileSync('src/styles/tokens.css', 'utf8');

function declarations(block: string) {
  return Object.fromEntries([...block.matchAll(/^\s*([\w-]+): ([^;]+);/gm)].map(([, key, value]) => [key, value]));
}

function block(pattern: RegExp): string {
  const match = css.match(pattern);
  if (!match) throw new Error(`Missing CSS block ${pattern}`);
  return match[1]!;
}

const sharedBlock = block(/(?:^|\n):root\s*\{([^}]*)\}/);
const lightBlock = block(/:root,\s*html\[data-theme="light"\]\s*\{([^}]*)\}/);
const darkMediaBlock = block(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}\s*\}/);
const manualDarkBlock = block(/html\[data-theme="dark"\]\s*\{([^}]*)\}/);

it('keeps the P0 tokens and shared values in the repository snapshot', () => {
  expect(declarations(sharedBlock)).toEqual(p0Shared);
  expect(declarations(lightBlock)).toEqual({ ...p0Light, ...stLight, ...stFixed });
});

it('declares the same setting tokens in both dark paths', () => {
  const expectedDark = { ...p0Dark, ...stDark, ...stFixed };
  expect(declarations(darkMediaBlock)).toEqual(expectedDark);
  expect(declarations(manualDarkBlock)).toEqual(expectedDark);
});

it('supports system follow and both manual overrides in cascade order', () => {
  expect(css).toContain(':root:not([data-theme="light"])');
  expect(css.indexOf(lightBlock)).toBeLessThan(css.indexOf(darkMediaBlock));
  expect(css.indexOf(darkMediaBlock)).toBeLessThan(css.indexOf(manualDarkBlock));
});
