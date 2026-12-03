import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Shell } from '@/components/shell/Shell';
import { t, zhCN } from '@/copy/zh-CN';
import { fixtureView } from '@/lib/view/fixture';
import { TodayScreen } from './TodayScreen';

function renderToday(state: string) {
  const fixture = fixtureView(state);
  const today = fixture.today!;
  render(<Shell view={fixture.shell}><TodayScreen view={today} /></Shell>);
  return today;
}

it.each([
  ['today', '23', '18', '5', '12'],
  ['today-edge', '1,284', '1,264', '20', '642'],
])('S-04 exact header in %s', (state, due, review, newCount, minutes) => {
  renderToday(state);
  expect(screen.getByTestId('td-date').textContent).toBe(t('today.date', { month: 12, day: 3, weekday: zhCN['date.weekdays'][3] }));
  expect(screen.getByTestId('td-title').textContent).toBe(t('today.title', { due }));
  expect(screen.getByTestId('td-sub').textContent).toBe(t('today.sub', { review, new: newCount, minutes }));
  expect(screen.getByTestId('td-start').textContent).toBe(t('today.start'));
});

it('S-04 FD10 keeps the boxes and shows only applicable header copy at zero due', () => {
  const view = { ...fixtureView('today').today!, due: 0, dueTomorrow: 0 };
  const { rerender } = render(<TodayScreen view={view} />);
  expect(screen.getByTestId('td-title').textContent).toBe(t('review.empty.title'));
  expect(screen.queryByTestId('td-sub')).toBeNull();
  expect(screen.queryByTestId('td-start')).toBeNull();
  for (const id of ['td-streak', 'td-fc', 'td-decks', 'td-recent']) expect(screen.getByTestId(id)).toBeInTheDocument();
  rerender(<TodayScreen view={{ ...view, dueTomorrow: 18 }} />);
  expect(screen.getByTestId('td-sub').textContent).toBe(t('review.empty.next', { count: 18 }));
});

it.each([['today', '12'], ['today-edge', '0']])('S-05 streak and 112 cells in %s', (state, streak) => {
  renderToday(state);
  const heat = screen.getByTestId('td-heat');
  expect(heat.children).toHaveLength(112);
  expect(heat).toHaveAttribute('data-count', '112');
  expect(screen.getByTestId('td-streak-num').textContent).toBe(streak);
});

it('S-06 seven daily values and forecast total', () => {
  renderToday('today');
  const columns = screen.getAllByTestId('td-fc-col');
  const values = ['23', '18', '11', '14', '9', '12', '9'];
  expect(columns.map(c => c.dataset.value)).toEqual(values);
  expect(screen.getAllByTestId('td-fc-value').map(el => el.textContent)).toEqual(values);
  const week = zhCN['date.weekdays'];
  expect(screen.getAllByTestId('td-fc-day').map(el => el.textContent)).toEqual([
    t('today.forecast.today'), week[4], week[5], week[6], week[0], week[1], week[2],
  ]);
  expect(screen.getByTestId('td-fc-total').textContent).toBe(t('today.forecast.total', { count: 96 }));
});

it('S-06 zero day keeps its number and omits its bar', () => {
  renderToday('today-edge');
  const last = within(screen.getAllByTestId('td-fc-col')[6]);
  expect(last.getByTestId('td-fc-value').textContent).toBe('0');
  expect(last.queryByTestId('td-fc-bar')).toBeNull();
  expect(screen.getByTestId('td-fc-total').textContent).toBe(t('today.forecast.total', { count: '1,448' }));
});

it.each([
  ['today', ['34', '52', '47', '28'], [68, 85, 41, 22]],
  ['today-edge', ['1,206', '34', '52', '0'], [7, 100, 85, 0]],
] as const)('S-07 ordered deck names, counts and mastery in %s', (state, counts, values) => {
  const view = renderToday(state);
  const rows = screen.getAllByTestId('td-deck-row');
  expect(rows).toHaveLength(4);
  rows.forEach((row, index) => {
    const item = within(row);
    expect(item.getByTestId('td-deck-name').textContent).toBe(view.decks[index].name);
    expect(item.getByTestId('td-deck-count').textContent).toBe(t('today.deck.count', { count: counts[index] }));
    expect(item.getByTestId('td-deck-pct').textContent).toBe(t('today.deck.mastery', { pct: values[index] }));
    expect(item.getByTestId('td-deck-bar')).toHaveAttribute('data-value', String(values[index]));
  });
});

it.each(['today', 'today-edge'])('S-08 recent source rows, metadata, status and links in %s', state => {
  const view = renderToday(state);
  const edge = state === 'today-edge';
  const metas = edge ? [
    [t('source.kind.pdf'), t('source.pages', { page: 3, pages: 212 })],
    [t('source.kind.web'), t('source.cards', { count: 61 })], [t('source.kind.web'), t('source.reason.login')],
  ] : [
    [t('source.kind.pdf'), t('source.pages', { page: 41, pages: 68 })],
    [t('source.kind.web'), t('source.cards', { count: 34 })], [t('source.kind.web'), t('source.cards', { count: 12 })],
  ];
  const states = edge ? ['running', 'review', 'failed'] : ['running', 'ready', 'ready'];
  const labels = edge
    ? [t('source.status.running', { progress: 1 }), t('source.status.review', { pending: 61 }), t('source.status.failed')]
    : [t('source.status.running', { progress: 62 }), t('source.status.ready'), t('source.status.ready')];
  const rows = screen.getAllByTestId('td-rec-row');
  expect(rows).toHaveLength(3);
  rows.forEach((row, i) => {
    const item = within(row);
    expect(row).toHaveAttribute('data-state', states[i]);
    expect(item.getByTestId('td-rec-title').textContent).toBe(view.recent[i].title);
    expect(item.getByTestId('td-rec-meta').textContent).toBe(metas[i].join(' · '));
    expect(item.getByTestId('td-rec-status').textContent).toBe(labels[i]);
    expect(item.getByTestId('td-rec-status')).toHaveAttribute('data-state', states[i]);
    const id = encodeURIComponent(view.recent[i].id);
    expect(row).toHaveAttribute('href', states[i] === 'ready' ? '/lesson/' + id : '/import?source=' + id);
  });
});

it('S-09 first run contains the date and welcome block', () => {
  renderToday('first-run');
  const empty = screen.getByTestId('td-empty');
  expect(empty.previousElementSibling).toBe(screen.getByTestId('td-date'));
  expect(within(empty).getByTestId('td-empty-title').textContent).toBe(t('today.empty.title'));
  expect(within(empty).getByTestId('td-empty-body').textContent).toBe(t('today.empty.body'));
  expect(within(empty).getByTestId('td-empty-cta').textContent).toBe(t('today.empty.cta'));
  for (const id of ['td-head', 'td-streak', 'td-fc', 'td-decks', 'td-recent']) expect(screen.queryByTestId(id)).toBeNull();
});

it('B-02 start and welcome actions have the correct destinations', () => {
  const { rerender } = render(<TodayScreen view={fixtureView('today').today!} />);
  expect(screen.getByTestId('td-start')).toHaveAttribute('href', '/review');
  rerender(<TodayScreen view={fixtureView('first-run').today!} />);
  expect(screen.getByTestId('td-empty-cta')).toHaveAttribute('href', '/import');
});
