import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LessonCard } from './LessonCard';
import { fixtureView } from '@/lib/view/fixture';

const pauseCard = vi.fn(async () => ({ ok: true as const }));
const handleCard = vi.fn(async () => ({ ok: true as const, outcome: 'done' as const, due: 24 }));
const saveCardEdit = vi.fn(async () => ({ ok: true as const, outcome: 'done' as const, due: 24 }));
vi.mock('@/app/actions/manage', () => ({ pauseCard: (...a: unknown[]) => pauseCard(...(a as [])), deleteCard: vi.fn() }));
vi.mock('@/app/actions/cards', () => ({
  handleCard: (...a: unknown[]) => handleCard(...(a as [])),
  saveCardEdit: (...a: unknown[]) => saveCardEdit(...(a as [])),
  createOwnCard: vi.fn(),
}));
vi.mock('@/app/actions/drafts', () => ({ validateDraftQuote: vi.fn(async () => true) }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  usePathname: () => '/lesson/x',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));
afterEach(() => { vi.clearAllMocks(); });

describe('LessonCard local optimistic state reset', () => {
  it('a new card prop with the previous boolean value overrides local paused and marked state', async () => {
    const pausedFrame = fixtureView('lesson-card-paused');
    const pausedLesson = pausedFrame.lesson!;
    const pausedCard = pausedLesson.sections[0]!.cards[0]!;
    expect(pausedCard.paused).toBe(true);
    const view = render(<LessonCard card={pausedCard} view={pausedLesson}
      initialOpen={{ cardId: pausedCard.id, tab: 'one', source: false }} initialManage="menu" />);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    fireEvent.click(screen.getByTestId('mg-card-resume'));
    await waitFor(() => expect(pauseCard).toHaveBeenCalledWith(pausedCard.id, false));
    await waitFor(() => expect(screen.queryByTestId('mg-card-paused')).toBeNull());
    view.rerender(<LessonCard card={{ ...pausedCard, paused: false }} view={pausedLesson} initialManage={undefined} />);
    expect(screen.queryByTestId('mg-card-paused')).toBeNull();
    view.rerender(<LessonCard card={{ ...pausedCard, paused: true }} view={pausedLesson} initialManage={undefined} />);
    expect(screen.getByTestId('mg-card-paused')).toBeInTheDocument();
    view.unmount();

    const markedFrame = fixtureView('fx-lesson-marked');
    const markedLesson = markedFrame.lesson!;
    const markedCard = markedLesson.sections.flatMap((s) => s.cards).find((card) => card.marked)!;
    const markedView = render(<LessonCard card={markedCard} view={markedLesson}
      initialOpen={{ cardId: markedCard.id, tab: 'one', source: false }} initialManage="menu" />);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    fireEvent.click(screen.getByTestId('fx-menu-back'));
    await waitFor(() => expect(handleCard).toHaveBeenCalledWith(markedCard.id, 'back'));
    await waitFor(() => expect(screen.queryByTestId('fx-card-marked')).toBeNull());
    markedView.rerender(<LessonCard card={{ ...markedCard, marked: undefined }} view={markedLesson} initialManage={undefined} />);
    expect(screen.queryByTestId('fx-card-marked')).toBeNull();
    markedView.rerender(<LessonCard card={{ ...markedCard, marked: true }} view={markedLesson} initialManage={undefined} />);
    expect(screen.getByTestId('fx-card-marked')).toBeInTheDocument();
  });
  it('D-02 pausing and resuming a waiting card, and editing it, clear the local marked chip immediately', async () => {
    const frame = fixtureView('fx-lesson-marked');
    const lesson = frame.lesson!;
    const waiting = lesson.sections.flatMap((s) => s.cards).find((c) => c.marked)!;
    const view = render(<LessonCard card={waiting} view={lesson}
      initialOpen={{ cardId: waiting.id, tab: 'one', source: false }} initialManage="menu" />);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.getByTestId('fx-card-marked')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('mg-card-pause'));
    await waitFor(() => expect(pauseCard).toHaveBeenCalledWith(waiting.id, true));
    await waitFor(() => expect(screen.getByTestId('mg-card-paused')).toBeInTheDocument());
    expect(screen.queryByTestId('fx-card-marked')).toBeNull();
    fireEvent.click(screen.getByTestId('mg-card-manage'));
    await waitFor(() => expect(screen.getByTestId('mg-card-resume')).toBeInTheDocument());
    expect(screen.queryByTestId('fx-menu-back')).toBeNull();
    fireEvent.click(screen.getByTestId('mg-card-resume'));
    await waitFor(() => expect(pauseCard).toHaveBeenCalledWith(waiting.id, false));
    await waitFor(() => expect(screen.queryByTestId('mg-card-paused')).toBeNull());
    expect(screen.queryByTestId('fx-card-marked')).toBeNull();
    fireEvent.click(screen.getByTestId('mg-card-manage'));
    await waitFor(() => expect(screen.getByTestId('fx-menu-edit')).toBeInTheDocument());
    expect(screen.queryByTestId('fx-menu-back')).toBeNull();
    fireEvent.keyDown(screen.getByTestId('mg-card-menu'), { key: 'Escape' });
    view.unmount();

    const editView = render(<LessonCard card={waiting} view={lesson}
      initialOpen={{ cardId: waiting.id, tab: 'one', source: false }} initialManage="menu" />);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    fireEvent.click(screen.getByTestId('fx-menu-edit'));
    await waitFor(() => expect(screen.getByTestId('ed-dialog')).toBeVisible());
    fireEvent.change(screen.getByTestId('ed-one'), { target: { value: 'edited answer' } });
    fireEvent.click(screen.getByTestId('ed-save'));
    await waitFor(() => expect(screen.queryByTestId('ed-dialog')).toBeNull());
    expect(screen.queryByTestId('fx-card-marked')).toBeNull();
    fireEvent.click(screen.getByTestId('mg-card-manage'));
    await waitFor(() => expect(screen.getByTestId('fx-menu-edit')).toBeInTheDocument());
    expect(screen.queryByTestId('fx-menu-back')).toBeNull();
    editView.unmount();
  });
});
