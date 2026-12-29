import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnswerBlock } from '@/components/answer/AnswerBlock';
import { FrameScreen } from '@/app/dev/frames/screens';
import { fixtureView } from '@/lib/view/fixture';
import { MarkedList } from './MarkedList';
import { ReviewScreen } from './ReviewScreen';
import { ReviewPageClient } from '@/app/(app)/review/ReviewPageClient';
import { t } from '@/copy/zh-CN';
import { stepText } from '@/lib/derive/review';
import { formatInt } from '@/lib/format/number';
import type { SrsCardFields } from '@/lib/srs/scheduler';
import type { ReviewPageSnapshot, ReviewSessionSnapshot } from '@/lib/srs/review-session-types';
import type { ReviewCard } from '@/lib/view/types';

const handleCard = vi.fn();
const saveCardEdit = vi.fn();
vi.mock('@/app/actions/cards', () => ({
  handleCard: (...args: unknown[]) => handleCard(...args),
  saveCardEdit: (...args: unknown[]) => saveCardEdit(...args),
  createOwnCard: vi.fn(),
}));
vi.mock('@/app/actions/drafts', () => ({ validateDraftQuote: vi.fn(async () => true) }));
vi.mock('@/app/actions/manage', () => ({ pauseCard: vi.fn(), deleteCard: vi.fn() }));
vi.mock('@/app/actions/review', () => ({
  rateReviewSession: vi.fn(), markReviewSession: vi.fn(), undoReviewSession: vi.fn(),
  reconcileReviewSession: vi.fn(), bootstrapReviewSession: vi.fn(),
}));
vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  usePathname: () => '/review',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

const card: ReviewCard = {
  id: 'card-1', q: 'Question one', one: 'Answer one', pts: ['p'], deep: 'd', followups: [],
  status: 'adopted', paused: false, difficulty: 1, level: 0,
  where: { kind: 'section', n: 1, title: 'Sec' },
  quote: { before: '', text: 'q', after: '', verified: true },
  sourceId: 's', deck: 'Deck', section: 'Sec', sourceTitle: 'Source',
};
const card2: ReviewCard = { ...card, id: 'card-2', q: 'Question two' };
const card3: ReviewCard = { ...card, id: 'card-3', q: 'Question three' };
function fields(): SrsCardFields {
  return { createdAt: '2026-12-01T00:00:00.000Z', due: '2026-12-20T00:00:00.000Z', stability: 1, difficultyFsrs: 5, elapsedDays: 1, scheduledDays: 1, learningSteps: 1, reps: 1, lapses: 0, state: 2, lastReview: null };
}
function active(extra: Partial<Extract<ReviewSessionSnapshot, { phase: 'active' }>> = {}): Extract<ReviewSessionSnapshot, { phase: 'active' }> {
  return {
    phase: 'active', step: { sessionId: 's', revision: 0, cardId: card.id }, card, fields: fields(),
    maxIntervalDays: 365, index: 1, total: 2, due: 2, last: null, ...extra,
  };
}
function dispatchClick(el: Element, detail: number) {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail });
  el.dispatchEvent(event);
  return event;
}
function hiddenStatus(): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[role="status"]')].find((el) => !el.matches('p'));
  if (!found) throw new Error('missing hidden status');
  return found;
}
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('P2-09 first review regression tests', () => {
  it('focus after removing the last row moves to the previous row question', async () => {
    handleCard.mockResolvedValue({ ok: true, outcome: 'done', due: 3 });
    render(<MarkedList place="page" cards={[card, card2, card3]} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
    fireEvent.click(screen.getAllByTestId('fx-row').at(-1)!.querySelector('[data-testid="fx-row-pause"]')!);
    await waitFor(() => expect(screen.getAllByTestId('fx-row')).toHaveLength(2));
    await waitFor(() => expect(screen.getAllByTestId('fx-row')[1]!.querySelector('[data-testid="fx-row-q"]')).toHaveFocus());
  });

  it('hidden status announces both FX-STEP text and FX-STEP-LAST text', async () => {
    const last = { kind: 'rated' as const, id: 'r1', day: '2026-12-19', cardId: 'prev', rating: 4 as const };
    const failedText = stepText({ state: 'mark-failed' }, false);
    const lastText = stepText({ state: 'rated', rating: 4 }, false);
    const markFail = vi.fn().mockRejectedValueOnce(new Error('boom'));
    render(<ReviewPageClient initial={active({ last })} markAction={markFail} readAction={vi.fn(async () => active({ last }))} />);
    await waitFor(() => expect(screen.getByTestId('rv-q')).toBeVisible());
    fireEvent.click(screen.getByTestId('fx-mark'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'mark-failed'));
    expect(hiddenStatus().textContent).toContain(failedText);
    expect(hiddenStatus().textContent).toContain(lastText);
    cleanup();

    const next = active({ step: { sessionId: 's', revision: 1, cardId: 'next' }, card: { ...card, id: 'next', q: 'Next' }, last });
    const staleMark = vi.fn(async () => next);
    render(<ReviewPageClient initial={active({ last })} markAction={staleMark} readAction={vi.fn(async () => active({ last }))} />);
    await waitFor(() => expect(screen.getByTestId('rv-q')).toBeVisible());
    fireEvent.click(screen.getByTestId('fx-mark'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'mark-stale'));
    expect(hiddenStatus().textContent).toContain(stepText({ state: 'mark-stale' }, false));
    expect(hiddenStatus().textContent).toContain(lastText);
    cleanup();

    for (const outcome of ['refused', 'refused-day'] as const) {
      const state = outcome === 'refused' ? 'refused' : 'refused-day';
      const undoAction = vi.fn(async () => ({ outcome, snapshot: next }));
      render(<ReviewPageClient initial={active({ last })} undoAction={undoAction} readAction={vi.fn(async () => active({ last }))} />);
      await waitFor(() => expect(screen.getByTestId('fx-undo')).toBeVisible());
      fireEvent.click(screen.getByTestId('fx-undo'));
      await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', state));
      expect(hiddenStatus().textContent).toContain(stepText({ state }, false));
      expect(hiddenStatus().textContent).toContain(lastText);
      cleanup();
    }
  });

  it('D-03 undoing a mark and more clear the hidden status when FX-STEP disappears', async () => {
    const markAction = vi.fn(async () => active({
      step: { sessionId: 's', revision: 1, cardId: card2.id }, card: card2, index: 2,
      last: { kind: 'marked', id: 'm1', day: '2026-12-19', cardId: card.id },
    }));
    const undoAction = vi.fn(async () => ({ outcome: 'undone' as const, snapshot: active({ last: null }) }));
    render(<ReviewPageClient initial={active()} markAction={markAction} undoAction={undoAction} readAction={vi.fn(async () => active())} />);
    await waitFor(() => expect(screen.getByTestId('rv-q')).toBeVisible());
    fireEvent.click(screen.getByTestId('fx-mark'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked'));
    expect(hiddenStatus().textContent).toBe(stepText({ state: 'marked' }, false));
    fireEvent.click(screen.getByTestId('fx-undo'));
    await waitFor(() => expect(screen.queryByTestId('fx-step')).toBeNull());
    expect(hiddenStatus().textContent).toBe('');
    expect(hiddenStatus().children).toHaveLength(0);
    cleanup();

    const start = active({ index: 1, total: 1 });
    const done: ReviewSessionSnapshot = {
      phase: 'done', done: { count: 1, good: 1, tomorrow: 0 }, due: 1, marked: [],
      last: { kind: 'rated', id: 'r1', day: '2026-12-19', cardId: card.id, rating: 4 },
    };
    const readAction = vi.fn<() => Promise<ReviewSessionSnapshot>>()
      .mockResolvedValueOnce(start)
      .mockResolvedValueOnce(active({ step: { sessionId: 'new-session', revision: 0, cardId: card2.id }, card: card2, index: 1, total: 2, last: null }));
    render(<ReviewPageClient initial={start} rateAction={vi.fn(async () => done)} readAction={readAction} />);
    await waitFor(() => expect(readAction).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId('rv-reveal'));
    fireEvent.click(document.querySelector('[data-testid="rv-rate"][data-rating="4"]')!);
    await waitFor(() => expect(screen.getByTestId('rv-done')).toBeVisible());
    expect(hiddenStatus().textContent).toBe(stepText({ state: 'rated', rating: 4 }, true));
    fireEvent.click(screen.getByTestId('fx-more'));
    await waitFor(() => expect(screen.getByTestId('rv-q')).toHaveTextContent('Question two'));
    expect(hiddenStatus().textContent).toBe('');
    expect(hiddenStatus().children).toHaveLength(0);
  });

  it('BLIND2-01 hidden status holds only the last change after a failed mark retry succeeds', async () => {
    const markAction = vi.fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(active({
        step: { sessionId: 's', revision: 1, cardId: card2.id }, card: card2, index: 2,
        last: { kind: 'marked', id: 'm1', day: '2026-12-19', cardId: card.id },
      }));
    render(<ReviewPageClient initial={active()} markAction={markAction} readAction={vi.fn(async () => active())} />);
    await waitFor(() => expect(screen.getByTestId('rv-q')).toBeVisible());
    fireEvent.click(screen.getByTestId('fx-mark'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'mark-failed'));
    expect(hiddenStatus().textContent).toBe(stepText({ state: 'mark-failed' }, false));
    fireEvent.click(screen.getByTestId('fx-mark'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked'));
    expect(hiddenStatus().textContent).toBe(stepText({ state: 'marked' }, false));
    expect(hiddenStatus().children).toHaveLength(1);
  });

  it('R1-01 before the first handled row a refresh brings newly marked cards', () => {
    const view = render(<MarkedList place="page" cards={[card, card2]} />);
    expect(screen.getAllByTestId('fx-row')).toHaveLength(2);
    view.rerender(<MarkedList place="page" cards={[card2, card3]} />);
    expect(screen.getAllByTestId('fx-row').map((el) => el.getAttribute('data-card'))).toEqual([card2.id, card3.id]);
    expect(screen.getByTestId('fx-list')).toHaveAttribute('data-count', '2');
    expect(screen.getByText(card3.q)).toBeVisible();
    expect(screen.queryByTestId('fx-said')).toBeNull();
  });

  it('R1-01 after the first handled row a refresh keeps rows, said and the open edit dialog input', async () => {
    handleCard.mockResolvedValue({ ok: true, outcome: 'done', due: 22 });
    const view = render(<MarkedList place="page" cards={[card, card2]} />);
    await waitFor(() => expect(screen.getAllByTestId('fx-row')).toHaveLength(2));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    fireEvent.click(screen.getAllByTestId('fx-row')[0]!.querySelector('[data-testid="fx-row-back"]')!);
    await waitFor(() => expect(screen.getAllByTestId('fx-row')).toHaveLength(1));
    expect(screen.getByTestId('fx-said')).toHaveTextContent(t('marked.said.back'));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    fireEvent.click(screen.getByTestId('fx-row-edit'));
    await waitFor(() => expect(screen.getByTestId('ed-dialog')).toBeVisible());
    fireEvent.change(screen.getByTestId('ed-q'), { target: { value: 'typed while open' } });
    view.rerender(<MarkedList place="page" cards={[card3]} />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(screen.getAllByTestId('fx-row').map((el) => el.getAttribute('data-card'))).toEqual([card2.id]);
    expect(screen.getByTestId('fx-said')).toHaveTextContent(t('marked.said.back'));
    expect(screen.getByTestId('ed-dialog')).toBeVisible();
    expect(screen.getByTestId('ed-q')).toHaveValue('typed while open');
    expect(screen.queryByText(card3.q)).toBeNull();
  });

  it('D-2 boot mark that resolves stale arms the half-second click guard', async () => {
    const base = active();
    const boot: ReviewPageSnapshot = { phase: 'boot', card: base.card, fields: base.fields, maxIntervalDays: base.maxIntervalDays, index: 1, total: base.total, due: base.due, last: base.last };
    const gate = Promise.withResolvers<ReviewSessionSnapshot>();
    const stale = active({
      step: { sessionId: 's', revision: 1, cardId: card2.id }, card: card2, index: 2,
      last: { kind: 'rated', id: 'r1', day: '2026-12-19', cardId: card.id, rating: 4 },
    });
    const markAction = vi.fn();
    const readAction = vi.fn<() => Promise<ReviewPageSnapshot>>().mockResolvedValueOnce(boot).mockResolvedValueOnce(stale);
    const initializeAction = vi.fn(() => gate.promise);
    render(<ReviewPageClient initial={boot} markAction={markAction} readAction={readAction} initializeAction={initializeAction} />);
    await waitFor(() => expect(initializeAction).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('fx-mark'));
    await act(async () => gate.resolve(stale));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'mark-stale'));
    const click = dispatchClick(screen.getByTestId('fx-mark'), 1);
    expect(click.defaultPrevented).toBe(true);
    expect(markAction).not.toHaveBeenCalled();
  });

  it('half-second capture exempts text inputs and treats rv-reveal double click only', async () => {
    const changedAt = { current: performance.now() };
    const onReveal = vi.fn();
    const onMark = vi.fn();
    render(<ReviewScreen view={{ phase: 'question', card, index: 1, total: 2, step: undefined }} changedAt={changedAt} onReveal={onReveal} onMark={onMark} />);
    const inputEvent = dispatchClick(screen.getByTestId('rv-input'), 1);
    expect(inputEvent.defaultPrevented).toBe(false);
    const revealSingle = dispatchClick(screen.getByTestId('rv-reveal'), 1);
    expect(revealSingle.defaultPrevented).toBe(false);
    expect(onReveal).toHaveBeenCalledTimes(1);
    const revealDouble = dispatchClick(screen.getByTestId('rv-reveal'), 2);
    expect(revealDouble.defaultPrevented).toBe(true);
    expect(onReveal).toHaveBeenCalledTimes(1);
    const markEvent = dispatchClick(screen.getByTestId('fx-mark'), 1);
    expect(markEvent.defaultPrevented).toBe(true);
    expect(onMark).not.toHaveBeenCalled();
    cleanup();

    render(<MarkedList place="page" cards={[card]} initial={{ dialog: { cardId: card.id, kind: 'edit' } }} />);
    await waitFor(() => expect(screen.getByTestId('ed-dialog')).toBeVisible());
    const textEvent = dispatchClick(screen.getByTestId('ed-q'), 1);
    expect(textEvent.defaultPrevented).toBe(false);
    const buttonEvent = dispatchClick(screen.getByTestId('ed-cancel'), 1);
    expect(buttonEvent.defaultPrevented).toBe(true);
  });

  it('FX-CLEAR-GO formats the count with formatInt', () => {
    render(<MarkedList place="page" cards={[]} initial={{ left: 1234 }} />);
    expect(screen.getByTestId('fx-clear-go')).toHaveTextContent(t('review.more', { count: formatInt(1234) }));
  });

  it('lesson page removes the marked chip immediately when \u653e\u56de\u590d\u4e60 succeeds', async () => {
    handleCard.mockResolvedValue({ ok: true, outcome: 'done', due: 24 });
    const view = fixtureView('fx-lesson-marked');
    render(<FrameScreen view={view} />);
    await waitFor(() => expect(screen.getByTestId('fx-card-marked')).toBeVisible());
    await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
    const back = screen.getByTestId('fx-menu-back');
    fireEvent.click(back);
    await waitFor(() => expect(screen.queryByTestId('fx-card-marked')).toBeNull());
  });

  it('B-FX-55 clicking a generated follow-up chip does not generate again', async () => {
    const onGenerate = vi.fn(async () => ({ state: 'added' as const }));
    const followed = { ...card, followups: ['Q?'], followupStates: [{ state: 'generated' as const }] };
    render(<AnswerBlock card={followed} sourceId="s" onGenerate={onGenerate} />);
    fireEvent.click(screen.getByTestId('an-fu-chip'));
    expect(onGenerate).not.toHaveBeenCalled();
  });
});
