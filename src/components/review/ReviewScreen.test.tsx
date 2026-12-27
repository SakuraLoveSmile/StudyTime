import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { t } from '@/copy/zh-CN';
import { data } from '@/lib/view/fixture/data';
import { Shell } from '@/components/shell/Shell';
import { fixtureView } from '@/lib/view/fixture';
import { ReviewScreen } from './ReviewScreen';

function show(state: string) {
  const { shell, review } = fixtureView('review-' + state);
  render(<Shell view={shell}><ReviewScreen view={review!} /></Shell>);
}

it.each(['question', 'answer', 'done', 'empty'])('S-01 S-02 selects review and sets the today badge for %s', phase => {
  show(phase);
  const nav = screen.getAllByTestId('sh-nav-item');
  expect(nav.map(link => link.dataset.target)).toEqual(['today', 'import', 'library', 'review', 'settings']);
  expect(nav.filter(link => link.dataset.current === 'true')).toEqual([nav[3]]);
  const badge = screen.queryByTestId('sh-nav-badge');
  if (phase === 'question' || phase === 'answer') {
    expect(within(nav[0]).getByTestId('sh-nav-badge')).toHaveTextContent(/^23$/);
  } else expect(badge).toBeNull();
});

it('S-23 renders the prompt, progress and reveal control', () => {
  show('question');
  expect(screen.getByTestId('rv-prog-text').textContent).toBe(t('review.progress', { index: 7, total: 23 }));
  expect(screen.getByTestId('rv-prog-deck').textContent).toBe(t('review.deck', { deck: 'Redis', section: data.cards['rdb-aof'].sec }));
  expect(screen.getByTestId('rv-prog-bar')).toHaveAttribute('data-value', '6');
  expect(screen.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'false');
  expect(screen.getByRole('textbox', { name: t('review.input.label') })).toHaveValue('');
  const reveal = screen.getByRole('button', { name: name => name.startsWith(t('review.reveal')) });
  expect(within(reveal).getByTestId('rv-reveal-kbd').textContent).toBe(t('review.reveal.key'));
  expect(screen.getByTestId('rv-keys').textContent).toBe(t('review.keys'));
  for (const id of ['rv-mine', 'an-tabs', 'rv-rates']) expect(screen.queryByTestId(id)).toBeNull();
});

it('S-24 renders the typed answer, shared tabs, source and four ordered intervals', () => {
  show('answer');
  expect(screen.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');
  expect(screen.getByTestId('rv-mine-label').textContent).toBe(t('review.mine'));
  expect(screen.getByTestId('rv-mine-text').textContent).toBe(data.review.mine);
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent(t('answer.tab.one'));
  expect(screen.getByTestId('rv-src').textContent).toBe(t('review.source', { source: data.lesson.title, where: data.cards['rdb-aof'].src.where }));
  expect(screen.getAllByTestId('rv-rate').map(el => el.dataset.rating)).toEqual(['1', '2', '3', '4']);
  expect(screen.getAllByTestId('rv-rate-label').map(el => el.textContent)).toEqual([t('review.rate.1'), t('review.rate.2'), t('review.rate.3'), t('review.rate.4')]);
  expect(screen.getAllByTestId('rv-rate-int').map(el => el.textContent)).toEqual(data.review.intervals.map((interval, index) => t('review.rate.interval', { key: index + 1, interval })));
  for (const id of ['rv-input', 'rv-reveal']) expect(screen.queryByTestId(id)).toBeNull();
});

it('S-25 renders distinct completion statistics and the home link', () => {
  show('done');
  expect(screen.getByTestId('rv-done-title').textContent).toBe(t('review.done.title'));
  expect(screen.getAllByTestId('rv-done-stat').map(el => el.textContent)).toEqual(['23' + t('review.done.count'), '18' + t('review.done.good'), '18' + t('review.done.tomorrow')]);
  expect(screen.getByRole('link', { name: t('action.home') })).toHaveAttribute('href', '/');
  expect(screen.queryByTestId('rv-prog')).toBeNull();
});

it('S-26 renders the next due count and both empty-state actions', () => {
  show('empty');
  expect(screen.getByTestId('rv-empty-title').textContent).toBe(t('review.empty.title'));
  expect(screen.getByTestId('rv-empty-body').textContent).toBe(t('review.empty.next', { count: 18 }) + t('review.empty.import'));
  const links = within(screen.getByTestId('rv-empty')).getAllByRole('link');
  expect(links.map(a => [a.textContent, a.getAttribute('href')])).toEqual([[t('action.import'), '/import'], [t('action.home'), '/']]);
  for (const id of ['rv-prog', 'rv-keys']) expect(screen.queryByTestId(id)).toBeNull();
});
