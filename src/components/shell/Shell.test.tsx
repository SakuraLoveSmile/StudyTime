import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { t } from '@/copy/zh-CN';
import { fixtureView } from '@/lib/view/fixture';
import { Shell } from './Shell';

function renderShell(state: string) {
  return render(<Shell view={fixtureView(state).shell}>{null}</Shell>);
}

it.each(['today', 'first-run', 'today-edge'])('S-01 navigation order and current page in %s', state => {
  renderShell(state);
  const nav = within(screen.getByTestId('sh-side'));
  const links = nav.getAllByRole('link');
  expect(links.map(link => link.dataset.target)).toEqual(['today', 'import', 'library', 'review', 'settings']);
  expect(links.map(link => link.firstElementChild?.textContent)).toEqual([
    t('nav.today'), t('nav.import'), t('nav.library'), t('nav.review'), t('nav.settings'),
  ]);
  expect(links.map(link => link.dataset.current)).toEqual(['true', 'false', 'false', 'false', 'false']);
  expect(nav.getByRole('link', { current: 'page' })).toBe(links[0]);
});

it.each([['today', '23', '23'], ['today-edge', '999+', '1284'], ['first-run', null, null]])(
  'S-02 due badge in %s', (state, text, count) => {
    renderShell(state!);
    if (text === null) {
      expect(screen.queryByTestId('sh-nav-badge')).toBeNull();
    } else {
      const badge = screen.getByTestId('sh-nav-badge');
      expect(badge.textContent).toBe(text);
      expect(badge).toHaveAttribute('data-count', count);
      expect(badge.closest('a')).toBe(screen.getAllByRole('link')[0]);
    }
  },
);

it('S-03 logo has the mark and app name', () => {
  renderShell('today');
  const logo = within(screen.getByTestId('sh-logo'));
  expect(logo.getByTestId('sh-logo-mark').textContent).toBe(t('app.mark'));
  expect(logo.getByTestId('sh-logo-name').textContent).toBe(t('app.name'));
});

it('B-01 navigation destinations and library current on a lesson', () => {
  renderShell('lesson-read');
  expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['/', '/import', '/library', '/review', '/settings']);
  expect(screen.getByRole('link', { current: 'page' })).toHaveAttribute('data-target', 'library');
});

it('S-ST-01 adds settings as the fifth link with aria-current only on its route', () => {
  render(<Shell view={{ screen: 'settings', due: 23 }}>{null}</Shell>);
  const nav = screen.getByTestId('sh-side');
  expect(nav).toHaveAttribute('aria-label', t('nav.mainLabel'));
  const links = within(nav).getAllByRole('link');
  expect(links).toHaveLength(5);
  const settings = links[4]!;
  expect(settings).toHaveAttribute('data-target', 'settings');
  expect(settings).toHaveAttribute('href', '/settings');
  expect(settings).toHaveAttribute('aria-current', 'page');
  expect(settings.textContent).toBe(t('nav.settings'));
  expect(settings.querySelector('[data-testid="sh-nav-badge"]')).toBeNull();
  expect(links.slice(0, 4).every(link => link.getAttribute('aria-current') === null)).toBe(true);
});
