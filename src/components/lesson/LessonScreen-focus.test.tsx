import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Shell } from '@/components/shell/Shell';
import { fixtureView } from '@/lib/view/fixture';
import { LessonScreen } from './LessonScreen';

const createOwnCard = vi.fn();
const refresh = vi.fn();
vi.mock('@/app/actions/cards', () => ({
  createOwnCard: (...args: unknown[]) => createOwnCard(...args),
  handleCard: vi.fn(), saveCardEdit: vi.fn(),
}));
vi.mock('@/app/actions/manage', () => ({ pauseCard: vi.fn(), deleteCard: vi.fn() }));
vi.mock('@/app/actions/drafts', () => ({ validateDraftQuote: vi.fn(async () => true) }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  usePathname: () => '/lesson/s', useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

it('D-3 a refresh that brings a new own card keeps focus in an open card menu', async () => {
  const user = userEvent.setup();
  const { lesson, lessonOpen, shell } = fixtureView('lesson-read');
  const original = lesson!;
  createOwnCard.mockResolvedValueOnce({ ok: true });
  const view = render(<Shell view={shell}><LessonScreen view={original} initialOpen={lessonOpen} /></Shell>);
  await user.click(screen.getAllByTestId('fx-write')[0]!);
  await user.type(screen.getByTestId('ed-q'), '\u81ea\u5199\u9898\u76ee');
  await user.type(screen.getByTestId('ed-one'), '\u81ea\u5199\u7b54\u6848');
  await user.click(screen.getByTestId('ed-save'));
  await waitFor(() => expect(createOwnCard).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByTestId('ed-dialog')).toBeNull());
  await user.click(screen.getAllByTestId('ls-card-head')[0]!);
  await user.click((await screen.findAllByTestId('mg-card-manage'))[0]!);
  const menuEdit = await screen.findByTestId('fx-menu-edit');
  await waitFor(() => expect(menuEdit).toHaveFocus());
  const newId = (createOwnCard.mock.calls[0]![0] as { id: string }).id;
  const newCard = { ...original.sections[0]!.cards[0]!, id: newId, q: '\u81ea\u5199\u9898\u76ee', one: '\u81ea\u5199\u7b54\u6848', own: true as const, kind: 'own' as const };
  const updated = { ...original, sections: original.sections.map((section, index) => index === 0 ? { ...section, cards: [...section.cards, newCard] } : section) };
  const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => { callback(0); return 1; });
  try {
    view.rerender(<Shell view={shell}><LessonScreen view={updated} initialOpen={lessonOpen} /></Shell>);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  } finally { raf.mockRestore(); }
  expect(screen.getByTestId('fx-menu-edit')).toBeVisible();
  expect(screen.getByTestId('fx-menu-edit')).toHaveFocus();
  expect(screen.getAllByTestId('ls-card').some((el) => el.getAttribute('data-card') === newId)).toBe(true);
});

it('R1-07 a retried write whose card is already mounted opens it and focuses its head', async () => {
  const user = userEvent.setup();
  const { lesson, lessonOpen, shell } = fixtureView('lesson-read');
  const original = lesson!;
  createOwnCard.mockRejectedValueOnce(new Error('response lost'));
  const view = render(<Shell view={shell}><LessonScreen view={original} initialOpen={lessonOpen} /></Shell>);
  await user.click(screen.getAllByTestId('fx-write')[0]!);
  await user.type(screen.getByTestId('ed-q'), '\u81ea\u5199\u9898\u76ee');
  await user.type(screen.getByTestId('ed-one'), '\u81ea\u5199\u7b54\u6848');
  await user.click(screen.getByTestId('ed-save'));
  await waitFor(() => expect(createOwnCard).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByTestId('ed-save-state')).toBeInTheDocument());
  const newId = (createOwnCard.mock.calls[0]![0] as { id: string }).id;
  const newCard = { ...original.sections[0]!.cards[0]!, id: newId, q: '\u81ea\u5199\u9898\u76ee', one: '\u81ea\u5199\u7b54\u6848', own: true as const, kind: 'own' as const };
  const updated = { ...original, sections: original.sections.map((section, index) => index === 0 ? { ...section, cards: [...section.cards, newCard] } : section) };
  const cardEl = () => screen.getAllByTestId('ls-card').find((el) => el.getAttribute('data-card') === newId)!;
  // The card was saved already; another card's pause refreshes the page in place, so
  // the new card is mounted collapsed while the dialog still holds its text.
  view.rerender(<Shell view={shell}><LessonScreen view={updated} initialOpen={lessonOpen} /></Shell>);
  expect(cardEl()).toHaveAttribute('data-open', 'false');
  createOwnCard.mockResolvedValueOnce({ ok: true });
  await user.click(screen.getByTestId('ed-save'));
  await waitFor(() => expect(screen.queryByTestId('ed-dialog')).toBeNull());
  await waitFor(() => expect(cardEl()).toHaveAttribute('data-open', 'true'));
  await waitFor(() => expect(cardEl().querySelector('[data-testid="ls-card-head"]')).toHaveFocus());
});
