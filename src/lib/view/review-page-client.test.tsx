import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReviewCard } from '@/lib/view/types';
import type { ReviewPageSnapshot, ReviewSessionSnapshot } from '@/lib/srs/review-session-types';
import type { SrsCardFields } from '@/lib/srs/scheduler';
import { ReviewPageClient } from '@/app/(app)/review/ReviewPageClient';

vi.mock('@/app/actions/review', () => ({ rateReviewSession: vi.fn(), markReviewSession: vi.fn(), undoReviewSession: vi.fn(), reconcileReviewSession: vi.fn(), bootstrapReviewSession: vi.fn() }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  usePathname: () => '/review',
}));



const card: ReviewCard = {
  sourceId: 'source-1',
  id: 'card-1',
  q: 'What is Redis persistence?',
  one: 'RDB and AOF.',
  pts: ['RDB', 'AOF'],
  deep: 'Details.',
  followups: [],
  status: 'adopted',
  paused: false,
  difficulty: 2,
  level: 2,
  where: { kind: 'section', n: 1, title: 'Persistence' },
  quote: { before: '', text: 'RDB and AOF.', after: '', verified: true },
  deck: 'Redis',
  section: 'Persistence',
  sourceTitle: 'Redis interview',
};

function srsFields(): SrsCardFields {
  return {
    createdAt: new Date(2026, 10, 1, 9).toISOString(),
    due: new Date(2026, 11, 5, 9).toISOString(),
    stability: 30,
    difficultyFsrs: 5,
    elapsedDays: 3,
    scheduledDays: 30,
    learningSteps: 5,
    reps: 6,
    lapses: 0,
    state: 2,
    lastReview: new Date(2026, 11, 1, 9).toISOString(),
  };
}

describe('SPEC 5.16 review client preview fields', () => {
  it('uses the persisted scheduler fields after rating 1 puts the same card back', async () => {
    const initial = {
      phase: 'active' as const,
      step: { sessionId: 'session-1', revision: 0, cardId: card.id },
      card, fields: srsFields(), maxIntervalDays: 365 as const, index: 1, total: 1, due: 1, last: null,
    };
    const rateAction = vi.fn(async () => ({
      ...initial, step: { ...initial.step, revision: 1 }, fields: {
        ...initial.fields, state: 3, learningSteps: 0, stability: 0,
      }, index: 2, total: 2,
    }));
    const readAction = vi.fn(async () => initial);
    render(<ReviewPageClient initial={initial} rateAction={rateAction} readAction={readAction} />);
    await waitFor(() => expect(readAction).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByTestId('rv-reveal'));
    const before = screen.getAllByTestId('rv-rate-int').map((node) => node.textContent);
    fireEvent.click(screen.getAllByTestId('rv-rate').find((node) => node.dataset.rating === '1')!);

    await waitFor(() => expect(screen.getByTestId('rv-prog-text')).toHaveTextContent('第 2 / 2 张'));
    expect(screen.getByTestId('rv-q')).toHaveTextContent('What is Redis persistence?');
    fireEvent.click(screen.getByTestId('rv-reveal'));
    const after = screen.getAllByTestId('rv-rate-int').map((node) => node.textContent);

    expect(rateAction).toHaveBeenCalledWith(initial.step, 1);
    expect(after).not.toEqual(before);
    expect(after.some((text) => text?.includes('分钟'))).toBe(true);
  });
});

const first: Extract<ReviewSessionSnapshot, { phase: 'active' }> = {
  phase: 'active', step: { sessionId: 'restore-1', revision: 0, cardId: card.id },
  card, fields: srsFields(), maxIntervalDays: 365, index: 1, total: 3, due: 3, last: null,
};
const next = {
  ...first, step: { ...first.step, revision: 1, cardId: 'next' },
  card: { ...first.card, id: 'next', q: 'Next confirmed question' }, index: 2, total: 2,
};

function persistedPageShow() {
  const event = new Event('pageshow');
  Object.defineProperty(event, 'persisted', { value: true });
  fireEvent(window, event);
}

it('preserves the draft and reveal on same-step reconciliation, but discards them when history resumes a later step', async () => {
  const original = Promise.withResolvers<ReviewSessionSnapshot>();
  const readAction = vi.fn<() => Promise<ReviewSessionSnapshot>>()
    .mockImplementationOnce(() => original.promise).mockResolvedValue(next);
  render(<ReviewPageClient initial={first} readAction={readAction} />);
  fireEvent.change(screen.getByTestId('rv-input'), { target: { value: 'local draft' } });
  fireEvent.click(screen.getByTestId('rv-reveal'));

  await act(async () => original.resolve({ ...first, total: 2 }));
  expect(screen.getByTestId('rv-prog-text')).toHaveTextContent('第 1 / 2 张');
  expect(screen.getByTestId('rv-mine-text')).toHaveTextContent('local draft');
  expect(screen.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');

  persistedPageShow();
  await waitFor(() => expect(screen.getByTestId('rv-q')).toHaveTextContent(next.card.q));
  expect(screen.getByTestId('rv-input')).toHaveValue('');
  expect(screen.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'false');
  expect(readAction).toHaveBeenCalledTimes(2);
});

it('does not let an earlier navigation read overwrite an already confirmed rating', async () => {
  const obsolete = Promise.withResolvers<ReviewSessionSnapshot>();
  const readAction = vi.fn(() => obsolete.promise);
  const rateAction = vi.fn(async () => next);
  render(<ReviewPageClient initial={first} readAction={readAction} rateAction={rateAction} />);
  await waitFor(() => expect(readAction).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByTestId('rv-reveal'));
  fireEvent.click(screen.getAllByTestId('rv-rate').find((node) => node.dataset.rating === '3')!);
  await waitFor(() => expect(screen.getByTestId('rv-q')).toHaveTextContent(next.card.q));

  await act(async () => obsolete.resolve(first));
  expect(screen.getByTestId('rv-q')).toHaveTextContent(next.card.q);
  expect(screen.getByTestId('rv-prog-text')).toHaveTextContent('第 2 / 2 张');
  expect(rateAction).toHaveBeenCalledTimes(1);
});

it('does not leave the completed card when only a routine read was queued during the last rating', async () => {
  const commit = Promise.withResolvers<ReviewSessionSnapshot>();
  const readAction = vi.fn(async () => first);
  const routineRead = vi.fn(async () => first);
  const rateAction = vi.fn(() => commit.promise);
  const component = render(<ReviewPageClient initial={first} readAction={readAction} rateAction={rateAction} />);
  await waitFor(() => expect(readAction).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByTestId('rv-reveal'));
  fireEvent.click(screen.getAllByTestId('rv-rate').find((node) => node.dataset.rating === '3')!);

  component.rerender(<ReviewPageClient initial={first} readAction={routineRead} rateAction={rateAction} />);
  await act(async () => {});
  await act(async () => commit.resolve({ phase: 'done', due: 0, last: null, marked: [], done: { count: 3, good: 3, tomorrow: 1 } }));
  expect(screen.getByTestId('rv-done')).toBeVisible();
  expect(readAction).toHaveBeenCalledTimes(1);
  expect(routineRead).not.toHaveBeenCalled();
});

it.each(['active', 'empty'] as const)(
  'reconciles a genuine history restore queued during the final score to the current %s view',
  async (phase) => {
    const commit = Promise.withResolvers<ReviewSessionSnapshot>();
    const current: ReviewSessionSnapshot = phase === 'empty' ? { phase: 'empty', due: 0, last: null, marked: [], nextDue: 4 } : {
      ...next, step: { ...next.step, sessionId: 'new-round', revision: 0 }, index: 1, total: 1,
    };
    const readAction = vi.fn<() => Promise<ReviewPageSnapshot>>()
      .mockResolvedValueOnce(first).mockResolvedValueOnce(current);
    const rateAction = vi.fn(() => commit.promise);
    render(<ReviewPageClient initial={first} readAction={readAction} rateAction={rateAction} />);
    await waitFor(() => expect(readAction).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId('rv-reveal'));
    fireEvent.click(screen.getAllByTestId('rv-rate').find((node) => node.dataset.rating === '3')!);
    persistedPageShow();
    await act(async () => commit.resolve({ phase: 'done', due: 0, last: null, marked: [], done: { count: 3, good: 3, tomorrow: 1 } }));
    await waitFor(() => expect(readAction).toHaveBeenCalledTimes(2));
    if (current.phase === 'active') {
      expect(screen.getByTestId('rv-q')).toHaveTextContent(current.card.q);
      expect(screen.getByTestId('rv-input')).toHaveValue('');
    } else {
      expect(screen.getByTestId('rv-empty')).toBeVisible();
    }
  },
);

it('keeps the provisional question unscoreable until the bootstrap cookie is confirmed', async () => {
  const cookie = Promise.withResolvers<ReviewSessionSnapshot>();
  const readAction = vi.fn<() => Promise<ReviewPageSnapshot>>()
    .mockResolvedValueOnce({ ...first, phase: 'boot', index: 1 }).mockImplementation(() => cookie.promise);
  const initializeAction = vi.fn(async () => first);
  const rateAction = vi.fn(async () => next);
  render(<ReviewPageClient initial={{ ...first, phase: 'boot', index: 1 }}
    initializeAction={initializeAction} readAction={readAction} rateAction={rateAction} />);

  await waitFor(() => expect(initializeAction).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByTestId('rv-input'), { target: { value: 'draft stays on this card' } });
  fireEvent.click(screen.getByTestId('rv-reveal'));
  expect(screen.queryAllByTestId('rv-rate')).toHaveLength(0);
  expect(rateAction).not.toHaveBeenCalled();

  await act(async () => cookie.resolve(first));
  expect(screen.getByTestId('rv-mine-text')).toHaveTextContent('draft stays on this card');
  expect(screen.getAllByTestId('rv-rate')).toHaveLength(4);
  expect(initializeAction).toHaveBeenCalledTimes(1);
});

it('shows retry feedback when all identity storage is blocked, and never sends a score', async () => {
  const readAction = vi.fn<() => Promise<ReviewPageSnapshot>>()
    .mockResolvedValue({ ...first, phase: 'boot', index: 1 });
  const initializeAction = vi.fn<() => Promise<ReviewSessionSnapshot>>()
    .mockRejectedValue(new Error('review browser storage unavailable'));
  const rateAction = vi.fn(async () => next);
  render(<ReviewPageClient initial={{ ...first, phase: 'boot', index: 1 }}
    initializeAction={initializeAction} readAction={readAction} rateAction={rateAction} />);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('恢复失败，请重试'));

  fireEvent.click(screen.getByTestId('rv-reveal'));
  await waitFor(() => expect(initializeAction).toHaveBeenCalledTimes(2));
  expect(screen.queryAllByTestId('rv-rate')).toHaveLength(0);
  expect(rateAction).not.toHaveBeenCalled();
});

it('reconciles a history event queued while a successful active rating response was delayed', async () => {
  const commit = Promise.withResolvers<ReviewSessionSnapshot>();
  const last = {
    ...next, step: { ...next.step, revision: 2, cardId: 'last' },
    card: { ...next.card, id: 'last', q: 'Already advanced in the other tab' }, index: 3, total: 3,
  };
  const readAction = vi.fn<() => Promise<ReviewPageSnapshot>>()
    .mockResolvedValueOnce(first).mockResolvedValueOnce(last);
  const rateAction = vi.fn(() => commit.promise);
  render(<ReviewPageClient initial={first} readAction={readAction} rateAction={rateAction} />);
  await waitFor(() => expect(readAction).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByTestId('rv-reveal'));
  fireEvent.click(screen.getAllByTestId('rv-rate').find((node) => node.dataset.rating === '3')!);

  persistedPageShow();
  await act(async () => commit.resolve(next));
  await waitFor(() => expect(screen.getByTestId('rv-q')).toHaveTextContent(last.card.q));
  expect(screen.getByTestId('rv-prog-text')).toHaveTextContent('第 3 / 3 张');
  expect(readAction).toHaveBeenCalledTimes(2);
});

it('does not restore a typed or revealed answer with the browser back-forward cache even on the same step', async () => {
  const readAction = vi.fn(async () => first);
  render(<ReviewPageClient initial={first} readAction={readAction} />);
  await waitFor(() => expect(readAction).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByTestId('rv-input'), { target: { value: 'unsaved private answer' } });
  fireEvent.click(screen.getByTestId('rv-reveal'));
  expect(screen.getByTestId('rv-mine-text')).toHaveTextContent('unsaved private answer');

  persistedPageShow();
  expect(screen.getByTestId('rv-input')).toHaveValue('');
  expect(screen.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'false');
  await waitFor(() => expect(readAction).toHaveBeenCalledTimes(2));
  expect(screen.getByTestId('rv-q')).toHaveTextContent(first.card.q);
  expect(screen.getByTestId('rv-input')).toHaveValue('');
});

it('does not initialize browser identity or warn when the no-cookie projection is empty', async () => {
  const empty = { phase: 'empty' as const, due: 0, last: null, marked: [], nextDue: 0 };
  const readAction = vi.fn(async () => empty);
  const initializeAction = vi.fn<() => Promise<ReviewSessionSnapshot>>()
    .mockRejectedValue(new Error('browser storage unavailable'));
  render(<ReviewPageClient initial={empty} readAction={readAction} initializeAction={initializeAction} />);

  await waitFor(() => expect(readAction).toHaveBeenCalledTimes(1));
  expect(screen.getByTestId('rv-empty')).toBeVisible();
  expect(screen.queryByText('恢复失败，请重试')).not.toBeInTheDocument();
  expect(initializeAction).not.toHaveBeenCalled();
});

it('boots when history restores a formerly empty view and a card is now due', async () => {
  const empty = { phase: 'empty' as const, due: 0, last: null, marked: [], nextDue: 0 };
  const readAction = vi.fn<() => Promise<ReviewPageSnapshot>>()
    .mockResolvedValueOnce(empty).mockResolvedValueOnce({ ...first, phase: 'boot', index: 1 })
    .mockResolvedValueOnce(first);
  const initializeAction = vi.fn(async () => first);
  render(<ReviewPageClient initial={empty} readAction={readAction} initializeAction={initializeAction} />);

  await waitFor(() => expect(readAction).toHaveBeenCalledTimes(1));
  expect(initializeAction).not.toHaveBeenCalled();
  persistedPageShow();
  await waitFor(() => expect(screen.getByTestId('rv-q')).toHaveTextContent(first.card.q));
  expect(initializeAction).toHaveBeenCalledTimes(1);
  expect(readAction).toHaveBeenCalledTimes(3);
});
