import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnswerBlock } from '@/components/answer/AnswerBlock';
import { DraftEditDialog } from '@/components/import/DraftEditDialog';
import { MarkedList } from './MarkedList';
import { ReviewPageClient } from '@/app/(app)/review/ReviewPageClient';
import { t } from '@/copy/zh-CN';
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
});
