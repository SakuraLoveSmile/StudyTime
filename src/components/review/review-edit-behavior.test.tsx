import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnswerBlock } from '@/components/answer/AnswerBlock';
import { DraftEditDialog } from '@/components/import/DraftEditDialog';
import { MarkedList } from './MarkedList';
import { ReviewPageClient } from '@/app/(app)/review/ReviewPageClient';
import { t } from '@/copy/zh-CN';
import type { SrsCardFields } from '@/lib/srs/scheduler';
import type { ReviewPageSnapshot, ReviewSessionSnapshot } from '@/lib/srs/review-session-types';
import type { DraftEditValues, ReviewCard } from '@/lib/view/types';

const handleCard = vi.fn();
const saveCardEdit = vi.fn();
vi.mock('@/app/actions/cards', () => ({
  handleCard: (...args: unknown[]) => handleCard(...args),
  saveCardEdit: (...args: unknown[]) => saveCardEdit(...args),
  createOwnCard: vi.fn(),
}));
vi.mock('@/app/actions/drafts', () => ({ validateDraftQuote: vi.fn(async () => true) }));
vi.mock('@/app/actions/review', () => ({
  rateReviewSession: vi.fn(), markReviewSession: vi.fn(), undoReviewSession: vi.fn(),
  reconcileReviewSession: vi.fn(), bootstrapReviewSession: vi.fn(),
}));
vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  usePathname: () => '/review',
  useRouter: () => ({ refresh: vi.fn() }),
}));

const card: ReviewCard = {
  id: 'card-1', q: 'Question', one: 'Answer', pts: ['p'], deep: 'd', followups: [],
  status: 'adopted', paused: false, difficulty: 1, level: 0,
  where: { kind: 'section', n: 1, title: 'Sec' },
  quote: { before: '', text: 'q', after: '', verified: true },
  sourceId: 's', deck: 'Deck', section: 'Sec', sourceTitle: 'Source',
};
function fields(): SrsCardFields {
  return { createdAt: '2026-12-01T00:00:00.000Z', due: '2026-12-20T00:00:00.000Z', stability: 1, difficultyFsrs: 5, elapsedDays: 1, scheduledDays: 1, learningSteps: 1, reps: 1, lapses: 0, state: 2, lastReview: null };
}
function activeSnapshot(extra: Partial<Extract<ReviewSessionSnapshot, { phase: 'active' }>> = {}): Extract<ReviewSessionSnapshot, { phase: 'active' }> {
  return {
    phase: 'active', step: { sessionId: 's', revision: 0, cardId: card.id }, card, fields: fields(),
    maxIntervalDays: 365, index: 1, total: 2, due: 2, last: null, ...extra,
  };
}

afterEach(() => { vi.clearAllMocks(); });

describe('P2-09 component behavior', () => {
  it('B-FX-02 B-FX-03 B-FX-04 B-FX-13 B-FX-23 mark before boot, failures, stale response, undo failure and live status', async () => {
    const boot: ReviewPageSnapshot = { ...activeSnapshot(), phase: 'boot', index: 1 };
    const bootGate = Promise.withResolvers<ReviewSessionSnapshot>();
    const markAction = vi.fn(async () => activeSnapshot({ step: { sessionId: 's', revision: 1, cardId: 'next' }, card: { ...card, id: 'next', q: 'Next' }, index: 2, total: 2, last: { kind: 'marked', id: 'm1', day: '2026-12-19', cardId: card.id } }));
    const readAction = vi.fn<() => Promise<ReviewPageSnapshot>>()
      .mockResolvedValueOnce(boot).mockResolvedValueOnce(boot)
      .mockResolvedValueOnce(activeSnapshot());
    const initializeAction = vi.fn(() => bootGate.promise);
    const bootRender = render(<ReviewPageClient initial={boot} markAction={markAction} readAction={readAction} initializeAction={initializeAction} />);
    await waitFor(() => expect(initializeAction).toHaveBeenCalled());
    const statuses = () => [...document.querySelectorAll('[role="status"]')];
    fireEvent.click(screen.getByTestId('fx-mark'));
    await act(async () => bootGate.resolve(activeSnapshot()));
    await waitFor(() => expect(markAction).toHaveBeenCalledTimes(1));
    expect(markAction).toHaveBeenCalledWith({ sessionId: 's', revision: 0, cardId: card.id });
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked'));
    const status = statuses().find((el) => !el.matches('p'))!;
    expect(status.textContent).toContain('\u4e0a\u4e00\u5f20\u6807\u4e86');
    bootRender.unmount();

    // failure keeps card and shows mark-failed, retry marks
    const markFail = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(activeSnapshot({
      step: { sessionId: 's', revision: 1, cardId: 'next' }, card: { ...card, id: 'next', q: 'Next' },
      last: { kind: 'marked', id: 'm2', day: '2026-12-19', cardId: card.id },
    }));
    const read2 = vi.fn(async () => activeSnapshot());
    const first = render(<ReviewPageClient initial={activeSnapshot()} markAction={markFail} readAction={read2} />);
    await waitFor(() => expect(read2).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('fx-mark'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'mark-failed'));
    expect(screen.getByTestId('rv-q')).toHaveTextContent('Question');
    fireEvent.click(screen.getByTestId('fx-mark'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked'));
    first.unmount();
    cleanup();

    // stale response shows mark-stale with the last step behind it
    const staleMark = vi.fn(async () => activeSnapshot({
      step: { sessionId: 's', revision: 1, cardId: 'next' }, card: { ...card, id: 'next', q: 'Next' },
      last: { kind: 'rated', id: 'r1', day: '2026-12-19', cardId: card.id, rating: 4 },
    }));
    const staleRender = render(<ReviewPageClient initial={activeSnapshot()} markAction={staleMark} readAction={vi.fn(async () => activeSnapshot())} />);
    void staleRender;
    await waitFor(() => expect(screen.getByTestId('rv-q')).toBeVisible());
    fireEvent.click(screen.getByTestId('fx-mark'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'mark-stale'));
    expect(screen.getByTestId('fx-step-last')).toHaveTextContent('\u4e0a\u4e00\u5f20\u8bc4\u4e86');
    expect(screen.getByTestId('fx-undo')).toBeInTheDocument();
    cleanup();

    // undo failure shows undo-failed and keeps undo
    const undoFail = vi.fn().mockRejectedValueOnce(new Error('fail'));
    const withLast = activeSnapshot({ last: { kind: 'rated', id: 'r1', day: '2026-12-19', cardId: card.id, rating: 4 } });
    render(<ReviewPageClient initial={withLast} undoAction={undoFail} readAction={vi.fn(async () => withLast)} />);
    await waitFor(() => expect(screen.getByTestId('fx-undo')).toBeVisible());
    fireEvent.click(screen.getByTestId('fx-undo'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'undo-failed'));
    expect(screen.getByTestId('fx-undo')).toBeInTheDocument();
  });

  it('B-FX-16 B-FX-21 keeps typed text for undo, blocks concurrent steps and announces changes', async () => {
    const next = activeSnapshot({ step: { sessionId: 's', revision: 1, cardId: 'next' }, card: { ...card, id: 'next', q: 'Next' }, index: 2, last: { kind: 'rated', id: 'r1', day: '2026-12-19', cardId: card.id, rating: 3 } });
    const gate = Promise.withResolvers<ReviewSessionSnapshot>();
    const rateAction = vi.fn(() => gate.promise);
    const markAction = vi.fn();
    const undoAction = vi.fn(async () => ({ outcome: 'undone' as const, snapshot: activeSnapshot({ last: null }) }));
    const readAction = vi.fn(async () => activeSnapshot());
    render(<ReviewPageClient initial={activeSnapshot()} rateAction={rateAction} markAction={markAction} undoAction={undoAction} readAction={readAction} />);
    await waitFor(() => expect(readAction).toHaveBeenCalled());
    fireEvent.change(screen.getByTestId('rv-input'), { target: { value: 'my answer' } });
    fireEvent.click(screen.getByTestId('rv-reveal'));
    fireEvent.click(document.querySelector('[data-testid="rv-rate"][data-rating="3"]')!);
    fireEvent.click(screen.getByTestId('fx-mark'));
    expect(markAction).not.toHaveBeenCalled();
    await act(async () => gate.resolve(next));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'rated'));
    await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
    fireEvent.click(screen.getByTestId('fx-undo'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'undone'));
    expect(screen.getByTestId('rv-mine-text')).toHaveTextContent('my answer');
    const hidden = [...document.querySelectorAll('[role="status"]')].find((el) => !el.matches('p'))!;
    expect(hidden.children.length).toBeGreaterThan(0);
  });

  it('B-FX-21 mutual exclusion covers rating, mark, undo, more and list rows with both dialogs', async () => {
    const last = { kind: 'rated' as const, id: 'r1', day: '2026-12-19', cardId: card.id, rating: 4 as const };
    const next = activeSnapshot({ step: { sessionId: 's', revision: 1, cardId: 'next' }, card: { ...card, id: 'next', q: 'Next' }, index: 2, last });
    const card2 = { ...card, id: 'card-2', q: 'Second' };

    // rating in flight blocks mark, undo and a second rating
    const rateGate = Promise.withResolvers<ReviewSessionSnapshot>();
    const rateAction = vi.fn(() => rateGate.promise);
    const markAction = vi.fn();
    const undoAction = vi.fn(async () => ({ outcome: 'undone' as const, snapshot: activeSnapshot({ last: null }) }));
    render(<ReviewPageClient initial={activeSnapshot({ last })} rateAction={rateAction} markAction={markAction} undoAction={undoAction} readAction={vi.fn(async () => activeSnapshot({ last }))} />);
    await waitFor(() => expect(screen.getByTestId('rv-q')).toBeVisible());
    fireEvent.click(screen.getByTestId('rv-reveal'));
    fireEvent.click(document.querySelector('[data-testid="rv-rate"][data-rating="3"]')!);
    fireEvent.click(screen.getByTestId('fx-mark'));
    fireEvent.click(screen.getByTestId('fx-undo'));
    fireEvent.click(document.querySelector('[data-testid="rv-rate"][data-rating="4"]')!);
    expect(rateAction).toHaveBeenCalledTimes(1);
    expect(markAction).not.toHaveBeenCalled();
    expect(undoAction).not.toHaveBeenCalled();
    await act(async () => rateGate.resolve(next));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'rated'));
    cleanup();

    // mark in flight blocks undo and a second mark
    const markGate = Promise.withResolvers<ReviewSessionSnapshot>();
    const markInFlight = vi.fn(() => markGate.promise);
    const undoDuringMark = vi.fn(async () => ({ outcome: 'undone' as const, snapshot: activeSnapshot({ last: null }) }));
    render(<ReviewPageClient initial={activeSnapshot({ last })} markAction={markInFlight} undoAction={undoDuringMark} readAction={vi.fn(async () => activeSnapshot({ last }))} />);
    await waitFor(() => expect(screen.getByTestId('rv-q')).toBeVisible());
    fireEvent.click(screen.getByTestId('fx-mark'));
    fireEvent.click(screen.getByTestId('fx-undo'));
    fireEvent.click(screen.getByTestId('fx-mark'));
    expect(markInFlight).toHaveBeenCalledTimes(1);
    expect(undoDuringMark).not.toHaveBeenCalled();
    await act(async () => markGate.resolve(activeSnapshot({ step: { sessionId: 's', revision: 1, cardId: 'next' }, card: { ...card, id: 'next', q: 'Next' }, index: 2, last: { kind: 'marked', id: 'm1', day: '2026-12-19', cardId: card.id } })));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'marked'));
    cleanup();

    // undo in flight blocks a mark and a second undo
    const undoGate = Promise.withResolvers<{ outcome: 'undone'; snapshot: ReviewSessionSnapshot }>();
    const undoInFlight = vi.fn(() => undoGate.promise);
    const markDuringUndo = vi.fn();
    render(<ReviewPageClient initial={activeSnapshot({ last })} markAction={markDuringUndo} undoAction={undoInFlight} readAction={vi.fn(async () => activeSnapshot({ last }))} />);
    await waitFor(() => expect(screen.getByTestId('fx-undo')).toBeVisible());
    fireEvent.click(screen.getByTestId('fx-undo'));
    fireEvent.click(screen.getByTestId('fx-mark'));
    fireEvent.click(screen.getByTestId('fx-undo'));
    expect(undoInFlight).toHaveBeenCalledTimes(1);
    expect(markDuringUndo).not.toHaveBeenCalled();
    await act(async () => undoGate.resolve({ outcome: 'undone', snapshot: activeSnapshot({ last: null }) }));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'undone'));
    cleanup();

    // The next-review action in flight blocks a second request
    const doneSnapshot: ReviewSessionSnapshot = { phase: 'done', done: { count: 1, good: 1, tomorrow: 0 }, due: 1, marked: [], last: null };
    const moreGate = Promise.withResolvers<ReviewSessionSnapshot>();
    const readAction = vi.fn<() => Promise<ReviewSessionSnapshot>>()
      .mockResolvedValueOnce(doneSnapshot).mockImplementationOnce(() => moreGate.promise);
    render(<ReviewPageClient initial={doneSnapshot} readAction={readAction} />);
    await waitFor(() => expect(readAction).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('fx-more')).toBeVisible());
    fireEvent.click(screen.getByTestId('fx-more'));
    await waitFor(() => expect(readAction).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByTestId('fx-more'));
    expect(readAction).toHaveBeenCalledTimes(2);
    await act(async () => moreGate.resolve(activeSnapshot({ last: null })));
    await waitFor(() => expect(screen.getByTestId('rv-q')).toBeVisible());
    cleanup();

    // every row button and opening both dialogs is blocked while a row request runs
    const rowGate = Promise.withResolvers<{ ok: true; outcome: 'done'; due: number }>();
    handleCard.mockReset();
    handleCard.mockImplementationOnce(() => rowGate.promise);
    render(<MarkedList place="page" cards={[card, card2]} />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    fireEvent.click(screen.getAllByTestId('fx-row')[0]!.querySelector('[data-testid="fx-row-back"]')!);
    await waitFor(() => expect(handleCard).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getAllByTestId('fx-row')[0]!.querySelector('[data-testid="fx-row-pause"]')!);
    fireEvent.click(screen.getAllByTestId('fx-row')[1]!.querySelector('[data-testid="fx-row-back"]')!);
    fireEvent.click(screen.getAllByTestId('fx-row')[1]!.querySelector('[data-testid="fx-row-pause"]')!);
    fireEvent.click(screen.getAllByTestId('fx-row')[0]!.querySelector('[data-testid="fx-row-edit"]')!);
    fireEvent.click(screen.getAllByTestId('fx-row')[0]!.querySelector('[data-testid="fx-row-delete"]')!);
    expect(handleCard).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('ed-dialog')).toBeNull();
    expect(screen.queryByTestId('mg-card-confirm')).toBeNull();
    await act(async () => rowGate.resolve({ ok: true, outcome: 'done', due: 1 }));
    await waitFor(() => expect(screen.getAllByTestId('fx-row')).toHaveLength(1));
    cleanup();

    // delete dialog: second confirm while the request runs sends nothing
    const deleteGate = Promise.withResolvers<{ ok: true; outcome: 'done'; due: number }>();
    handleCard.mockReset();
    handleCard.mockImplementationOnce(() => deleteGate.promise);
    render(<MarkedList place="page" cards={[card]} initial={{ dialog: { cardId: card.id, kind: 'delete' } }} />);
    await waitFor(() => expect(screen.getByTestId('mg-card-confirm')).toBeVisible());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    fireEvent.click(screen.getByTestId('mg-card-confirm-ok'));
    await waitFor(() => expect(handleCard).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId('mg-card-confirm-ok'));
    expect(handleCard).toHaveBeenCalledTimes(1);
    expect(handleCard).toHaveBeenCalledWith(card.id, 'deleted');
    await act(async () => deleteGate.resolve({ ok: true, outcome: 'done', due: 0 }));
    await waitFor(() => expect(screen.queryByTestId('mg-card-confirm')).toBeNull());
    cleanup();

    // edit dialog: second save while the request runs sends nothing
    const editGate = Promise.withResolvers<{ ok: true; outcome: 'done'; due: number }>();
    saveCardEdit.mockReset();
    saveCardEdit.mockImplementationOnce(() => editGate.promise);
    render(<MarkedList place="page" cards={[card]} initial={{ dialog: { cardId: card.id, kind: 'edit' } }} />);
    await waitFor(() => expect(screen.getByTestId('ed-dialog')).toBeVisible());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    fireEvent.click(screen.getByTestId('ed-save'));
    await waitFor(() => expect(saveCardEdit).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId('ed-save'));
    expect(saveCardEdit).toHaveBeenCalledTimes(1);
    await act(async () => editGate.resolve({ ok: true, outcome: 'done', due: 1 }));
    await waitFor(() => expect(screen.queryByTestId('ed-dialog')).toBeNull());
    cleanup();
  });

  it('D-02 clearing the last row clears FX-SAID and a later list does not inherit it', async () => {
    handleCard.mockResolvedValue({ ok: true, outcome: 'done', due: 1 });
    const cardB = { ...card, id: 'card-b', q: 'Second' };
    const view = render(<MarkedList place="page" cards={[card]} />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    fireEvent.click(screen.getByTestId('fx-row-pause'));
    await waitFor(() => expect(screen.getByTestId('fx-clear')).toBeVisible());
    expect(screen.queryByTestId('fx-said')).toBeNull();
    view.rerender(<MarkedList place="page" cards={[cardB]} />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(screen.queryByTestId('fx-row')).toBeNull();
    expect(screen.queryByTestId('fx-said')).toBeNull();
    view.unmount();
    render(<MarkedList place="page" cards={[cardB]} />);
    expect(screen.getAllByTestId('fx-row')).toHaveLength(1);
    expect(screen.queryByTestId('fx-said')).toBeNull();
  });

  it('D-03 emptying the selected tab resets selection to one and keeps it when content returns', () => {
    const full = { ...card, pts: ['point'], deep: 'deep answer' };
    const { rerender } = render(<AnswerBlock card={full} sourceId="s" />);
    fireEvent.click(screen.getAllByTestId('an-tab').find((el) => el.getAttribute('data-tab') === 'deep')!);
    expect(screen.getAllByTestId('an-tab').find((el) => el.getAttribute('aria-selected') === 'true')).toHaveAttribute('data-tab', 'deep');
    rerender(<AnswerBlock card={{ ...full, deep: '' }} sourceId="s" />);
    expect(screen.getAllByTestId('an-tab').find((el) => el.getAttribute('aria-selected') === 'true')).toHaveAttribute('data-tab', 'one');
    rerender(<AnswerBlock card={full} sourceId="s" />);
    expect(screen.getAllByTestId('an-tab').find((el) => el.getAttribute('aria-selected') === 'true')).toHaveAttribute('data-tab', 'one');
    expect(screen.getByTestId('an-pane')).toHaveAttribute('data-pane', 'one');
  });

  it('D-04 draft save revalidates an unchanged quote', async () => {
    const validate = vi.fn(async () => true);
    const save = vi.fn(async () => ({ id: 'draft', q: 'Question', a: 'Answer', quote: 'old quote', verified: true }));
    render(<DraftEditDialog start={{ q: 'Question', one: 'Answer', ptsText: '', deep: '', quote: 'old quote' }}
      verified={false} initialQuoteState="missing" onValidateQuote={validate} onSave={save}
      onSaved={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('ed-save'));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(validate).toHaveBeenCalledWith('old quote');
    expect(screen.getByTestId('ed-quote-state')).toHaveAttribute('data-state', 'ok');
  });

  it('D-01 a snapshot with a new session clears typed input even when the same card is in front', async () => {
    const last = { kind: 'rated' as const, id: 'r1', day: '2026-12-19', cardId: card.id, rating: 4 as const };
    const undoAction = vi.fn(async () => ({
      outcome: 'refused-day' as const,
      snapshot: activeSnapshot({ step: { sessionId: 'new-session', revision: 0, cardId: card.id }, card, index: 1, total: 2, last: null }),
    }));
    render(<ReviewPageClient initial={activeSnapshot({ last })} undoAction={undoAction} readAction={vi.fn(async () => activeSnapshot({ last }))} />);
    await waitFor(() => expect(screen.getByTestId('fx-undo')).toBeVisible());
    fireEvent.change(screen.getByTestId('rv-input'), { target: { value: 'yesterday draft' } });
    expect(screen.getByTestId('rv-input')).toHaveValue('yesterday draft');
    fireEvent.click(screen.getByTestId('fx-undo'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'refused-day'));
    expect(screen.getByTestId('rv-input')).toHaveValue('');
    cleanup();

    const markAction = vi.fn(async () => activeSnapshot({
      step: { sessionId: 'new-session', revision: 0, cardId: card.id }, card, index: 1, total: 2, last: null,
    }));
    render(<ReviewPageClient initial={activeSnapshot()} markAction={markAction} readAction={vi.fn(async () => activeSnapshot())} />);
    await waitFor(() => expect(screen.getByTestId('rv-q')).toBeVisible());
    fireEvent.change(screen.getByTestId('rv-input'), { target: { value: 'midnight draft' } });
    fireEvent.click(screen.getByTestId('fx-mark'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'mark-stale'));
    expect(screen.getByTestId('rv-input')).toHaveValue('');
  });

  it('R1-06 undo from a finished round back into the same round keeps the other card’s typed text', async () => {
    const card2: ReviewCard = { ...card, id: 'card-2', q: 'Second' };
    const started = activeSnapshot();
    const second = activeSnapshot({
      step: { sessionId: 's', revision: 1, cardId: card2.id }, card: card2, index: 2, total: 2,
      last: { kind: 'rated', id: 'r1', day: '2026-12-19', cardId: card.id, rating: 4 },
    });
    const backToFirst = activeSnapshot({
      step: { sessionId: 's', revision: 3, cardId: card.id }, card, index: 1, total: 2, last: null,
    });
    const done: ReviewSessionSnapshot = {
      phase: 'done', done: { count: 1, good: 1, tomorrow: 0 }, due: 1, marked: [],
      last: { kind: 'rated', id: 'r2', day: '2026-12-19', cardId: card.id, rating: 4 },
    };
    const rateAction = vi.fn()
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce(done)
      .mockResolvedValueOnce(second);
    const undoAction = vi.fn(async () => ({ outcome: 'undone' as const, snapshot: backToFirst }));
    render(<ReviewPageClient initial={started} rateAction={rateAction} undoAction={undoAction} readAction={vi.fn(async () => started)} />);
    await waitFor(() => expect(screen.getByTestId('rv-q')).toBeVisible());
    fireEvent.click(screen.getByTestId('rv-reveal'));
    fireEvent.click(document.querySelector('[data-testid="rv-rate"][data-rating="4"]')!);
    await waitFor(() => expect(screen.getByTestId('rv-q')).toHaveTextContent('Second'));
    fireEvent.change(screen.getByTestId('rv-input'), { target: { value: 'draft of B' } });
    await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
    fireEvent.click(screen.getByTestId('fx-undo'));
    await waitFor(() => expect(screen.getByTestId('rv-q')).toHaveTextContent('Question'));
    await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
    fireEvent.click(document.querySelector('[data-testid="rv-rate"][data-rating="4"]')!);
    await waitFor(() => expect(screen.getByTestId('rv-done')).toBeVisible());
    await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
    fireEvent.click(screen.getByTestId('fx-undo'));
    await waitFor(() => expect(screen.getByTestId('rv-q')).toHaveTextContent('Question'));
    await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
    fireEvent.click(document.querySelector('[data-testid="rv-rate"][data-rating="4"]')!);
    await waitFor(() => expect(screen.getByTestId('rv-q')).toHaveTextContent('Second'));
    expect(screen.getByTestId('rv-input')).toHaveValue('draft of B');
  });

  it('B-FX-16 undo from the finished page brings the typed text back with the card', async () => {
    const done: ReviewSessionSnapshot = {
      phase: 'done', done: { count: 1, good: 1, tomorrow: 0 }, due: 1, marked: [],
      last: { kind: 'rated', id: 'r1', day: '2026-12-19', cardId: card.id, rating: 4 },
    };
    const undoAction = vi.fn(async () => ({
      outcome: 'undone' as const,
      snapshot: activeSnapshot({ step: { sessionId: 's', revision: 2, cardId: card.id }, last: null }),
    }));
    render(<ReviewPageClient initial={activeSnapshot()} rateAction={vi.fn(async () => done)} undoAction={undoAction} readAction={vi.fn(async () => activeSnapshot())} />);
    await waitFor(() => expect(screen.getByTestId('rv-q')).toBeVisible());
    fireEvent.change(screen.getByTestId('rv-input'), { target: { value: 'done draft' } });
    fireEvent.click(screen.getByTestId('rv-reveal'));
    fireEvent.click(document.querySelector('[data-testid="rv-rate"][data-rating="4"]')!);
    await waitFor(() => expect(screen.getByTestId('rv-done')).toBeVisible());
    await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
    fireEvent.click(screen.getByTestId('fx-undo'));
    await waitFor(() => expect(screen.getByTestId('fx-step')).toHaveAttribute('data-state', 'undone'));
    expect(screen.getByTestId('rv-mine-text')).toHaveTextContent('done draft');
  });

  it('BLIND2-01 MarkedList hidden status replaces a row failure with the last result', async () => {
    handleCard.mockReset();
    handleCard.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ ok: true, outcome: 'done', due: 2 });
    render(<MarkedList place="page" cards={[card, { ...card, id: 'card-2', q: 'Second' }]} />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    const status = () => [...document.querySelectorAll('[role="status"]')].find((el) => !el.matches('p'))!;
    fireEvent.click(screen.getAllByTestId('fx-row')[0]!.querySelector('[data-testid="fx-row-pause"]')!);
    await waitFor(() => expect(screen.getByTestId('fx-row-err')).toHaveTextContent(t('card.pause.failed')));
    expect(status().textContent).toBe(t('card.pause.failed'));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    fireEvent.click(screen.getAllByTestId('fx-row')[0]!.querySelector('[data-testid="fx-row-pause"]')!);
    await waitFor(() => expect(screen.getAllByTestId('fx-row')).toHaveLength(1));
    expect(status().textContent).toBe(t('card.paused'));
    expect(status().children).toHaveLength(1);
  });

  it('BLIND2-02 late quote validation never overwrites a restored original quote state', async () => {
    const gate = Promise.withResolvers<boolean>();
    const validate = vi.fn(() => gate.promise);
    render(<DraftEditDialog start={{ q: 'Question', one: 'Answer', ptsText: '', deep: '', quote: 'original quote' }}
      mode="edit" verified needsQuote onValidateQuote={validate}
      onSave={vi.fn(async () => 'ok')} onSaved={vi.fn()} onClose={vi.fn()} />);
    const quote = screen.getByTestId('ed-quote');
    expect(screen.getByTestId('ed-quote-state')).toHaveAttribute('data-state', 'ok');
    fireEvent.change(quote, { target: { value: 'invalid quote' } });
    fireEvent.blur(quote);
    await waitFor(() => expect(validate).toHaveBeenCalledWith('invalid quote'));
    fireEvent.change(quote, { target: { value: 'original quote' } });
    expect(screen.getByTestId('ed-quote-state')).toHaveAttribute('data-state', 'ok');
    await act(async () => gate.resolve(false));
    expect(screen.getByTestId('ed-quote-state')).toHaveAttribute('data-state', 'ok');
    expect(quote).toHaveValue('original quote');
  });

  it('R1-02 a done to empty round transition replaces the part list instance', async () => {
    handleCard.mockResolvedValue({ ok: true, outcome: 'done', due: 1 });
    const doneSnapshot: ReviewSessionSnapshot = { phase: 'done', done: { count: 1, good: 1, tomorrow: 0 }, due: 1, marked: [card], last: null };
    const emptySnapshot: ReviewSessionSnapshot = { phase: 'empty', nextDue: 0, due: 0, marked: [], last: null };
    const readAction = vi.fn<() => Promise<ReviewSessionSnapshot>>()
      .mockResolvedValueOnce(doneSnapshot).mockResolvedValueOnce(emptySnapshot);
    render(<ReviewPageClient initial={doneSnapshot} readAction={readAction} />);
    await waitFor(() => expect(readAction).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('fx-row')).toBeVisible());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    fireEvent.click(screen.getByTestId('fx-row-back'));
    await waitFor(() => expect(screen.getByTestId('fx-clear')).toHaveAttribute('data-state', 'handled'));
    await waitFor(() => expect(screen.getByTestId('fx-more')).toBeVisible());
    fireEvent.click(screen.getByTestId('fx-more'));
    await waitFor(() => expect(screen.getByTestId('rv-empty-title')).toBeVisible());
    expect(screen.queryByTestId('fx-clear')).toBeNull();
  });

  it('R1-03 saved edit and closed gone edit show saved and gone branch states', async () => {
    const other = { ...card, id: 'card-other', q: 'Other' };
    saveCardEdit.mockResolvedValueOnce({ ok: true, outcome: 'gone', due: 2 });
    render(<MarkedList place="page" cards={[card, other]} initial={{ dialog: { cardId: card.id, kind: 'edit' } }} />);
    await waitFor(() => expect(screen.getByTestId('ed-dialog')).toBeVisible());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    fireEvent.click(screen.getByTestId('ed-save'));
    await waitFor(() => expect(screen.queryByTestId('ed-dialog')).toBeNull());
    expect(screen.getByTestId('fx-said')).toHaveAttribute('data-state', 'saved');
    expect(screen.getByTestId('fx-said')).toHaveTextContent(t('marked.said.saved'));
    expect(screen.getAllByTestId('fx-row')).toHaveLength(1);
    cleanup();

    saveCardEdit.mockResolvedValueOnce({ ok: false, gone: 'card' });
    render(<MarkedList place="page" cards={[card, other]} initial={{ dialog: { cardId: card.id, kind: 'edit' } }} />);
    await waitFor(() => expect(screen.getByTestId('ed-dialog')).toBeVisible());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    fireEvent.click(screen.getByTestId('ed-save'));
    await waitFor(() => expect(screen.getByTestId('ed-save-state')).toHaveTextContent(t('card.save.gone')));
    expect(screen.getByTestId('ed-dialog')).toBeVisible();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 550)); });
    fireEvent.click(screen.getByTestId('ed-cancel'));
    await waitFor(() => expect(screen.queryByTestId('ed-dialog')).toBeNull());
    expect(screen.getByTestId('fx-said')).toHaveAttribute('data-state', 'gone');
    expect(screen.getByTestId('fx-said')).toHaveTextContent(t('marked.said.gone'));
    expect(screen.getAllByTestId('fx-row')).toHaveLength(1);
  });

  it('B-FX-30 keeps a row error after failure and clears it on retry', async () => {
    handleCard.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true, outcome: 'done', due: 2 });
    render(<MarkedList place="page" cards={[card]} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
    fireEvent.click(screen.getByTestId('fx-row-pause'));
    await waitFor(() => expect(screen.getByTestId('fx-row-err')).toHaveTextContent(t('card.pause.failed')));
    expect(screen.getByTestId('fx-row')).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
    fireEvent.click(screen.getByTestId('fx-row-pause'));
    await waitFor(() => expect(screen.getByTestId('fx-clear')).toBeInTheDocument());
    expect(screen.queryByTestId('fx-row-err')).toBeNull();
  });

  it('B-FX-43 arrow keys move only over existing answer tabs', () => {
    render(<AnswerBlock card={card} sourceId="s" />);
    expect(screen.getAllByTestId('an-tab')).toHaveLength(3);
    fireEvent.keyDown(screen.getAllByTestId('an-tab')[0]!, { key: 'ArrowLeft' });
    expect(screen.getAllByTestId('an-tab').find((el) => el.getAttribute('aria-selected') === 'true')).toHaveAttribute('data-tab', 'deep');
    fireEvent.keyDown(screen.getAllByTestId('an-tab')[2]!, { key: 'ArrowRight' });
    expect(screen.getAllByTestId('an-tab').find((el) => el.getAttribute('aria-selected') === 'true')).toHaveAttribute('data-tab', 'one');
  });

  it('B-FX-45 write dialog save stays disabled until question and one-line answer are filled', async () => {
    const onSave = vi.fn(async () => 'ok');
    render(<DraftEditDialog start={{ q: '', one: '', ptsText: '', deep: '', quote: '' }} mode="write" needsQuote={false}
      onSave={onSave} onSaved={vi.fn()} onClose={vi.fn()} />);
    const save = screen.getByTestId('ed-save');
    expect(save).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(save);
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('ed-q'), { target: { value: '  ' } });
    fireEvent.change(screen.getByTestId('ed-one'), { target: { value: 'answer' } });
    expect(save).toHaveAttribute('aria-disabled', 'true');
    fireEvent.change(screen.getByTestId('ed-q'), { target: { value: 'question' } });
    expect(save).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(save);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  });

  it('R1-04 the field limit counts Unicode code points, so 200 emoji fit in the question field', async () => {
    const user = userEvent.setup();
    render(<DraftEditDialog start={{ q: '', one: '', ptsText: '', deep: '', quote: '' }} mode="write" needsQuote={false}
      onSave={vi.fn(async () => 'ok')} onSaved={vi.fn()} onClose={vi.fn()} />);
    const q = screen.getByTestId('ed-q');
    await user.click(q);
    await user.paste('😀'.repeat(200));
    expect(Array.from((q as HTMLInputElement).value)).toHaveLength(200);
    await user.type(q, '😀');
    expect(Array.from((q as HTMLInputElement).value)).toHaveLength(200);
    await user.clear(q);
    await user.paste('a'.repeat(200));
    expect((q as HTMLInputElement).value).toHaveLength(200);
    await user.type(q, 'a');
    expect((q as HTMLInputElement).value).toHaveLength(200);
  });

  it('R1-04 an edited card whose stored question already holds 200 emoji can stay that long and cannot grow', async () => {
    const user = userEvent.setup();
    const long = '😀'.repeat(200);
    render(<DraftEditDialog start={{ q: long, one: 'Answer', ptsText: '', deep: '', quote: '' }} mode="edit" needsQuote={false}
      onSave={vi.fn(async () => 'ok')} onSaved={vi.fn()} onClose={vi.fn()} />);
    const q = screen.getByTestId('ed-q');
    expect(Array.from((q as HTMLInputElement).value)).toHaveLength(200);
    await user.click(q);
    await user.paste('😀');
    expect(Array.from((q as HTMLInputElement).value)).toHaveLength(200);
  });

  it('R1-09 a composing preedit is kept whole past the code-point limit and capped when composition ends', async () => {
    let saved: DraftEditValues | null = null;
    const onSave = vi.fn(async (values: DraftEditValues) => { saved = values; return 'ok'; });
    render(<DraftEditDialog start={{ q: '', one: '', ptsText: '', deep: '', quote: '' }} mode="write" needsQuote={false}
      onSave={onSave} onSaved={vi.fn()} onClose={vi.fn()} />);
    const q = screen.getByTestId('ed-q') as HTMLInputElement;
    const one = screen.getByTestId('ed-one') as HTMLTextAreaElement;
    const head = '\u4e2d'.repeat(199);
    fireEvent.change(q, { target: { value: head } });
    expect(q.value).toBe(head);
    fireEvent.compositionStart(q);
    expect(q).not.toHaveAttribute('maxlength');
    fireEvent.change(q, { target: { value: `${head}zhong` } });
    expect(q.value).toBe(`${head}zhong`);
    fireEvent.compositionEnd(q, { data: 'zhong' });
    expect(q.value).toBe(`${head}z`);
    expect(Array.from(q.value)).toHaveLength(200);
    expect(q).toHaveAttribute('maxlength', '400');
    fireEvent.change(one, { target: { value: 'answer' } });
    fireEvent.click(screen.getByTestId('ed-save'));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(saved).toMatchObject({ q: `${head}z`, one: 'answer' });
  });

  it('R1-09 draft mode keeps the preedit whole on all five fields and caps each on composition end', async () => {
    render(<DraftEditDialog start={{ q: 'Q', one: 'A', ptsText: '', deep: '', quote: 'quote' }}
      onValidateQuote={vi.fn(async () => true)} onSave={vi.fn(async () => 'ok')} onSaved={vi.fn()} onClose={vi.fn()} />);
    const fields: Array<[string, number]> = [
      ['ed-q', 200], ['ed-one', 500], ['ed-pts', 1000], ['ed-deep', 1000], ['ed-quote', 300],
    ];
    for (const [id, limit] of fields) {
      const el = screen.getByTestId(id) as HTMLInputElement;
      const head = 'a'.repeat(limit - 1);
      fireEvent.change(el, { target: { value: head } });
      expect(el.value).toBe(head);
      fireEvent.compositionStart(el);
      expect(el).not.toHaveAttribute('maxlength');
      fireEvent.change(el, { target: { value: `${head}zhong` } });
      expect(el.value).toBe(`${head}zhong`);
      fireEvent.compositionEnd(el, { data: 'zhong' });
      expect(el.value).toBe(`${head}z`);
      expect(Array.from(el.value)).toHaveLength(limit);
      expect(el).toHaveAttribute('maxlength', String(limit * 2));
    }
  });

  it('R1-09 edit mode counts emoji by code point through composition and still caps pasted text', async () => {
    const user = userEvent.setup();
    const head = '\u{1F600}'.repeat(199);
    render(<DraftEditDialog start={{ q: head, one: 'Answer', ptsText: '', deep: '', quote: '' }} mode="edit" needsQuote={false}
      onSave={vi.fn(async () => 'ok')} onSaved={vi.fn()} onClose={vi.fn()} />);
    const q = screen.getByTestId('ed-q') as HTMLInputElement;
    expect(Array.from(q.value)).toHaveLength(199);
    fireEvent.compositionStart(q);
    fireEvent.change(q, { target: { value: `${head}\u4e2d` } });
    expect(Array.from(q.value)).toHaveLength(200);
    expect(q.value).toBe(`${head}\u4e2d`);
    fireEvent.compositionEnd(q, { data: '\u4e2d' });
    expect(q.value).toBe(`${head}\u4e2d`);
    expect(q).toHaveAttribute('maxlength', '400');
    await user.click(q);
    await user.paste('\u{1F600}');
    expect(Array.from(q.value)).toHaveLength(200);
  });

  it('R1-09 an edited field loaded above the limit keeps its length as the ceiling through composition', () => {
    const loaded = 'a'.repeat(210);
    render(<DraftEditDialog start={{ q: loaded, one: 'Answer', ptsText: '', deep: '', quote: '' }} mode="edit" needsQuote={false}
      onSave={vi.fn(async () => 'ok')} onSaved={vi.fn()} onClose={vi.fn()} />);
    const q = screen.getByTestId('ed-q') as HTMLInputElement;
    expect(q.value).toBe(loaded);
    fireEvent.compositionStart(q);
    fireEvent.change(q, { target: { value: `${loaded}zhong` } });
    expect(q.value).toBe(`${loaded}zhong`);
    fireEvent.compositionEnd(q, { data: 'zhong' });
    expect(q.value).toBe(loaded);
    expect(q).toHaveAttribute('maxlength', '420');
  });

  it('R1-09 pasting over-limit text in draft mode is still capped at once', async () => {
    const user = userEvent.setup();
    render(<DraftEditDialog start={{ q: 'Q', one: 'A', ptsText: '', deep: '', quote: 'quote' }}
      onValidateQuote={vi.fn(async () => true)} onSave={vi.fn(async () => 'ok')} onSaved={vi.fn()} onClose={vi.fn()} />);
    const pts = screen.getByTestId('ed-pts') as HTMLTextAreaElement;
    await user.click(pts);
    await user.paste('a'.repeat(1200));
    expect(pts.value).toHaveLength(1000);
  });
});
