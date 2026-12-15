// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { getSettings } = vi.hoisted(() => ({ getSettings: vi.fn() }));
vi.mock('@/lib/db/repo', () => ({ getSettings }));

import { DEFAULT_SETTINGS, type SettingsValues } from '@/lib/settings/schema';
import RootLayout from './root-layout';

afterEach(() => {
  getSettings.mockReset();
});

function html(settings: SettingsValues): string {
  getSettings.mockReturnValue(settings);
  return renderToStaticMarkup(<RootLayout><div /></RootLayout>);
}

describe('P1-04 SSR theme and font scale', () => {
  it('omits data-theme and the font scale style for system defaults', () => {
    const markup = html({ ...DEFAULT_SETTINGS });
    expect(markup).toContain('<html lang="zh-CN">');
    expect(markup).not.toContain('data-theme');
    expect(markup).not.toContain('--font-scale');
    expect(markup).not.toContain('<script');
  });

  it('renders manual light and dark themes directly on <html>', () => {
    expect(html({ ...DEFAULT_SETTINGS, theme: 'light' })).toContain('<html lang="zh-CN" data-theme="light">');
    expect(html({ ...DEFAULT_SETTINGS, theme: 'dark' })).toContain('<html lang="zh-CN" data-theme="dark">');
  });

  it('renders the font scale inline only when it differs from 1', () => {
    expect(html({ ...DEFAULT_SETTINGS, fontScale: 1.15 }))
      .toContain('style="--font-scale:1.15"');
    expect(html({ ...DEFAULT_SETTINGS, theme: 'dark', fontScale: 1.25 }))
      .toContain('data-theme="dark" style="--font-scale:1.25"');
  });

  it('falls back to defaults when settings cannot be read', () => {
    getSettings.mockImplementation(() => { throw new Error('database unavailable'); });
    const markup = renderToStaticMarkup(<RootLayout><div /></RootLayout>);
    expect(markup).toContain('<html lang="zh-CN">');
    expect(markup).not.toContain('data-theme');
  });
});
