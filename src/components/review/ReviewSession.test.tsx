import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { t } from '@/copy/zh-CN';
import type { Intervals } from '@/lib/derive/review';
import { fixtureView } from '@/lib/view/fixture';
import { ReviewSession } from './ReviewSession';

const card = fixtureView('review-question').review!.card!;
const second = { ...card, id: 'second', q: 'Second question' };
const preview = (): Intervals => [60_000, 600_000, 86_400_000, 864_000_000];

it('B-18 B-19 respects typing and composition, previews once, then advances without sending the answer', async () => {
  const user = userEvent.setup();
  const rate = vi.fn().mockResolvedValue({ dueTomorrow: 9 });
  const getPreview = vi.fn(preview);
  render(<ReviewSession queue={[card, second]} preview={getPreview} rate={rate} nextDue={0} />);
  await user.keyboard('3');
  fireEvent.keyDown(document, { key: ' ', isComposing: true });
  expect(getPreview).not.toHaveBeenCalled();
  const input = screen.getByRole('textbox');
  await user.type(input, ' a 3 ');
  expect(input).toHaveValue(' a 3 ');
  expect(rate).not.toHaveBeenCalled();
  await user.tab();
  await user.keyboard(' ');
  expect(getPreview).toHaveBeenCalledExactlyOnceWith(card.id, expect.any(Date));
  expect(screen.getByTestId('rv-mine-text').textContent).toBe(' a 3 ');
  await user.keyboard('3');
  expect(rate.mock.calls).toEqual([[card.id, 3]]);
  expect(screen.getByTestId('rv-q').textContent).toBe(second.q);
  expect(screen.getByTestId('rv-prog-bar')).toHaveAttribute('data-value', '1');
  expect(screen.getByRole('textbox')).toHaveValue('');
});

it('B-21 appends a forgotten card once and counts each card by its first rating', async () => {
  const user = userEvent.setup();
  const rate = vi.fn().mockResolvedValueOnce({ dueTomorrow: 1 }).mockResolvedValueOnce({ dueTomorrow: 2 }).mockResolvedValueOnce({ dueTomorrow: 3 });
  const { rerender } = render(<ReviewSession queue={[card, second]} preview={preview} rate={rate} nextDue={0} />);
  rerender(<ReviewSession queue={[]} preview={preview} rate={rate} nextDue={0} />);
  await user.click(screen.getByTestId('rv-reveal'));
  await user.click(screen.getAllByTestId('rv-rate')[0]);
  expect(screen.getByTestId('rv-prog-text').textContent).toBe(t('review.progress', { index: 2, total: 3 }));
  expect(screen.getByTestId('rv-q').textContent).toBe(second.q);
  await user.keyboard(' 4');
  expect(screen.getByTestId('rv-q').textContent).toBe(card.q);
  await user.keyboard(' 1');
  expect(screen.getAllByTestId('rv-done-num').map(el => el.textContent)).toEqual(['2', '1', '3']);
  expect(rate.mock.calls).toEqual([[card.id, 1], [second.id, 4], [card.id, 1]]);
});

it('B-24 ignores simultaneous click and key ratings and permits a retry after rejection', async () => {
  const user = userEvent.setup();
  const pending = Promise.withResolvers<{ dueTomorrow: number }>();
  const rate = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ dueTomorrow: 1 });
  render(<ReviewSession queue={[card]} preview={preview} rate={rate} nextDue={0} />);
  await user.type(screen.getByRole('textbox'), '  ');
  await user.click(screen.getByTestId('rv-reveal'));
  expect(screen.queryByTestId('rv-mine')).toBeNull();
  await user.dblClick(screen.getAllByTestId('rv-rate')[1]);
  await user.keyboard('4');
  expect(rate.mock.calls).toEqual([[card.id, 2]]);
  await act(async () => pending.reject(new Error('write failed')));
  expect(screen.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');
  await user.keyboard('3');
  expect(rate.mock.calls).toEqual([[card.id, 2], [card.id, 3]]);
  expect(screen.getByTestId('rv-done')).toBeVisible();
});

it('S-26 omits the next batch sentence when no cards are due tomorrow', () => {
  render(<ReviewSession queue={[]} preview={preview} rate={vi.fn()} nextDue={0} />);
  expect(screen.getByTestId('rv-empty-body').textContent).toBe(t('review.empty.import'));
});
