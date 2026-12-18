import { render, screen, within } from '@testing-library/react';
import { it, expect } from 'vitest';
import { Shell } from '@/components/shell/Shell';
import { t } from '@/copy/zh-CN';
import { fixtureView } from '@/lib/view/fixture';
import { LibraryScreen } from './LibraryScreen';

function renderState(state: string) {
  const { library, shell } = fixtureView(state);
  render(<Shell view={shell}><LibraryScreen view={library!} /></Shell>);
  return library!;
}

it('S-01 S-16 displays four decks with the specified counts and destinations', () => {
  const view = renderState('library');
  expect(screen.getByRole('link', { current: 'page' })).toHaveAttribute('data-target', 'library');
  expect(screen.getByTestId('lb-sub')).toHaveTextContent(t('library.sub', { sources: 7, decks: 4 }));
  expect(screen.getByTestId('lb-import')).toHaveAttribute('href', '/import');
  const groups = screen.getAllByTestId('lb-group');
  expect(groups.map(g => g.dataset.deck)).toEqual(view.groups.map(g => g.deck.name));
  expect(groups.map(g => within(g).getAllByTestId('lb-row').length)).toEqual([1, 3, 2, 1]);
  const sizes = [34, 52, 47, 28], percents = [68, 85, 41, 22];
  expect(screen.getAllByTestId('lb-group-meta').map(el => el.textContent)).toEqual(sizes.map((count, i) => t('library.group.meta', { count, pct: percents[i] })));
  const [jvm, aqs] = within(groups[2]).getAllByTestId('lb-row');
  const latest = new Date().getFullYear() === 2026;
  const date = (month: number, day: number) => t(latest ? 'date.monthDay' : 'date.yearMonthDay', { year: 2026, month, day });
  expect(within(jvm).getByTestId('lb-row-meta').textContent).toBe([t('source.kind.pdf'), date(12, 3)].join(' · '));
  expect(within(jvm).getByTestId('lb-row-status').textContent).toBe(t('source.status.running', { progress: 62 }));
  expect(within(aqs).getByTestId('lb-row-meta').textContent).toBe([t('source.kind.text'), t('source.cards', { count: 47 }), date(11, 25)].join(' · '));
  expect(within(aqs).getByTestId('lb-row-status').textContent).toBe(t('source.status.review', { pending: 5 }));
  expect(aqs).toHaveAttribute('href', '/import?source=' + encodeURIComponent(view.groups[2].sources[1].id));
  expect(within(groups[0]).getByTestId('lb-row')).toHaveAttribute('href', '/lesson/' + encodeURIComponent(view.groups[0].sources[0].id));
});

it('S-01 S-17 shows the empty block and its import action', () => {
  renderState('library-empty');
  expect(screen.getByRole('link', { current: 'page' })).toHaveAttribute('data-target', 'library');
  const empty = within(screen.getByTestId('lb-empty'));
  expect(empty.getByTestId('lb-empty-title')).toHaveTextContent(t('library.empty.title'));
  expect(empty.getByTestId('lb-empty-body')).toHaveTextContent(t('library.empty.body'));
  expect(empty.getByTestId('lb-empty-cta')).toHaveTextContent(t('action.import'));
  expect(empty.getByTestId('lb-empty-cta')).toHaveAttribute('href', '/import');
  for (const id of ['lb-sub','lb-import','lb-group']) expect(screen.queryByTestId(id)).toBeNull();
});

it('S-01 places the search landmark between the header and the library contents', () => {
  renderState('library');
  const header = screen.getByTestId('lb-hdr');
  const form = screen.getByTestId('ps-form');
  const group = screen.getAllByTestId('lb-group')[0]!;
  expect(header.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(form.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByTestId('lb-sub')).toBeVisible();
});

it('S-01 keeps the search landmark below the empty library heading', () => {
  renderState('library-empty');
  const header = screen.getByTestId('lb-hdr');
  const form = screen.getByTestId('ps-form');
  const empty = screen.getByTestId('lb-empty');
  expect(header.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(form.compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(form).toBeVisible();
  expect(screen.queryByTestId('lb-sub')).toBeNull();
});
