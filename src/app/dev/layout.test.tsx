// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

const { getSettings } = vi.hoisted(() => ({ getSettings: vi.fn() }));
vi.mock('@/lib/db/repo', () => ({ getSettings }));

import DevLayout from './layout';

it('renders dev frames with a static root layout that never reads database settings', () => {
  const markup = renderToStaticMarkup(<DevLayout><div /></DevLayout>);
  expect(markup).toMatch(/^<html lang="zh-CN">/);
  expect(markup).not.toContain('data-theme');
  expect(markup).not.toContain('--font-scale');
  expect(getSettings).not.toHaveBeenCalled();
});
