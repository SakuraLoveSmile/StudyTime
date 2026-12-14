import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import * as actions from '@/app/actions/manage';
import { t } from '@/copy/zh-CN';
import { LibraryScreen } from '@/components/library/LibraryScreen';
import { LessonScreen } from '@/components/lesson/LessonScreen';
import { RenameDeckDialog } from '@/components/manage/SourceDialogs';
import { fixtureView } from '@/lib/view/fixture';
import type { LessonView, LibraryView, ManageFrame } from '@/lib/view/types';

vi.mock('@/app/actions/manage', () => ({
  pauseCard: vi.fn(),
  deleteCard: vi.fn(),
  renameDeck: vi.fn(),
  moveSource: vi.fn(),
  deleteSource: vi.fn(),
}));

const mocked = vi.mocked(actions);

beforeEach(() => {
  vi.clearAllMocks();
  mocked.pauseCard.mockResolvedValue({ ok: true });
  mocked.deleteCard.mockResolvedValue({ ok: true });
  mocked.renameDeck.mockResolvedValue({ ok: true });
  mocked.moveSource.mockResolvedValue({ ok: true });
  mocked.deleteSource.mockResolvedValue({ ok: true });
});

function library(state: string) {
  const frame = fixtureView(state);
  return { view: frame.library!, manage: frame.manage };
}

function sourceId(manage: ManageFrame | undefined): string {
  return manage && 'sourceId' in manage ? manage.sourceId : '';
}

function lesson(state: string) {
  const frame = fixtureView(state);
  return { view: frame.lesson!, open: frame.lessonOpen, manage: frame.manage };
}

it('S-MG-04 hides management on running rows and opens the source menu on the Redis row', () => {
  const { view, manage } = library('library-source-menu');
  render(<LibraryScreen view={view} initialManage={manage} />);
  expect(screen.getByTestId('lb-sub')).toHaveTextContent(t('library.sub', { sources: 8, decks: 4 }));
  expect(screen.getAllByTestId('lb-row')).toHaveLength(8);
  expect(screen.getAllByTestId('mg-source-manage')).toHaveLength(7);
  const runningRow = [...screen.getAllByTestId('mg-source-row')].find((row) => row.dataset.state === 'running')!;
  expect(within(runningRow).queryByTestId('mg-source-manage')).toBeNull();
  const expanded = screen.getAllByTestId('mg-source-manage').find((button) => button.getAttribute('aria-expanded') === 'true')!;
  expect(expanded.closest('a')).toBeNull();
  const menu = screen.getByTestId('mg-source-menu');
  expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent))
    .toEqual([t('source.move'), t('source.rename'), t('source.delete')]);
});

it('S-MG-05 renders the rename conflict with the input focused and save aria-disabled', () => {
  const { view, manage } = library('library-rename-deck');
  render(<LibraryScreen view={view} initialManage={manage} />);
  const dialog = screen.getByTestId('mg-rename');
  expect(dialog).toHaveAttribute('role', 'dialog');
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(screen.getByTestId('mg-rename-input')).toHaveValue('Redis');
  expect(screen.getByTestId('mg-rename-input')).toHaveFocus();
  expect(screen.getByTestId('mg-rename-error')).toHaveTextContent(t('deck.rename.conflict'));
  expect(screen.getByTestId('mg-rename-save')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId('mg-rename-hint')).toHaveTextContent(t('deck.rename.hint'));
});

it('S-MG-06 renders the source delete warning, theme impact and cancel focus', () => {
  const { view, manage } = library('library-delete-source');
  render(<LibraryScreen view={view} initialManage={manage} />);
  const dialog = screen.getByTestId('mg-source-confirm');
  expect(dialog).toHaveAttribute('role', 'dialog');
  const source = view.groups.flatMap((group) => group.sources).find((row) => row.id === sourceId(manage))!;
  expect(screen.getByTestId('mg-source-confirm-target')).toHaveTextContent(source.title);
  expect(screen.getByTestId('mg-source-confirm-warn')).toHaveTextContent(t('source.delete.warning', { cards: source.cards ?? 0 }));
  expect(screen.getByTestId('mg-source-confirm-theme')).toHaveTextContent('React');
  expect(screen.getByTestId('mg-source-confirm-cancel')).toHaveFocus();
});

it('B-MG-16 omits the theme impact when the deck keeps other sources', () => {
  const { view } = library('library-delete-source');
  const multi = view.groups.find((group) => group.sources.length > 1)!;
  const source = multi.sources.find((row) => row.status !== 'running')!;
  render(<LibraryScreen view={view} initialManage={{ kind: 'delete-source', sourceId: source.id }} />);
  expect(screen.getByTestId('mg-source-confirm-target')).toHaveTextContent(source.title);
  expect(screen.queryByTestId('mg-source-confirm-theme')).toBeNull();
  expect(screen.getByTestId('mg-source-confirm-cancel')).toHaveFocus();
});

it('S-MG-11 renders the move dialog with only other themes and the source context', () => {
  const { view, manage } = library('library-move-source');
  render(<LibraryScreen view={view} initialManage={manage} />);
  const select = screen.getByTestId('mg-move-select') as HTMLSelectElement;
  expect(select).toHaveValue('Redis');
  expect([...select.options].map((option) => option.textContent)).toEqual(view.groups.map((group) => group.deck.name).filter((name) => name !== 'React'));
  expect(select).toHaveFocus();
  const source = view.groups.flatMap((group) => group.sources).find((row) => row.id === sourceId(manage))!;
  expect(screen.getByTestId('mg-move-source')).toHaveTextContent(t('source.move.source', { title: source.title, deck: 'React' }));
});

it('deletes the last source, hides it locally and focuses the import action', async () => {
  const user = userEvent.setup();
  const { view, manage } = library('library-delete-source');
  render(<LibraryScreen view={view} initialManage={manage} />);
  await user.click(screen.getByTestId('mg-source-confirm-ok'));
  expect(mocked.deleteSource).toHaveBeenCalledWith(sourceId(manage));
  await waitFor(() => expect(screen.queryByTestId('mg-source-confirm')).toBeNull());
  await waitFor(() => expect(screen.getByTestId('lb-import')).toHaveFocus());
});

it('S-MG-01 opens the card menu only on the adopted expanded card and pauses it', async () => {
  const user = userEvent.setup();
  const { view, open, manage } = lesson('lesson-card-menu');
  render(<LessonScreen view={view} initialOpen={open} initialManage={manage} />);
  const manageButton = screen.getByTestId('mg-card-manage');
  expect(manageButton).toHaveTextContent(t('action.manage'));
  expect(manageButton).toHaveAttribute('aria-haspopup', 'menu');
  expect(manageButton).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByTestId('mg-card-menu')).toBeInTheDocument();
  expect(screen.getAllByTestId('mg-card-manage')).toHaveLength(1);
  await user.click(screen.getByTestId('mg-card-pause'));
  expect(mocked.pauseCard).toHaveBeenCalledWith('java-meta', true);
  await waitFor(() => expect(screen.getByTestId('mg-card-paused')).toHaveTextContent(t('card.paused')));
});

it('S-MG-03 opens the delete card dialog with cancel focus and no menu', () => {
  const { view, open, manage } = lesson('lesson-delete-card');
  render(<LessonScreen view={view} initialOpen={open} initialManage={manage} />);
  expect(screen.getByTestId('mg-card-confirm')).toHaveAttribute('role', 'dialog');
  const card = view.sections.flatMap((section) => section.cards).find((entry) => entry.id === 'java-meta')!;
  expect(screen.getByTestId('mg-card-confirm-target')).toHaveTextContent(card.q);
  expect(screen.getByTestId('mg-card-confirm-warn')).toHaveTextContent(t('card.delete.warning'));
  expect(screen.getByTestId('mg-card-confirm-cancel')).toHaveFocus();
  expect(screen.queryByTestId('mg-card-menu')).toBeNull();
});

it('deletes the G4 metadata card after confirmation and focuses the next section', async () => {
  const user = userEvent.setup();
  const { view, open, manage } = lesson('lesson-delete-card');
  render(<LessonScreen view={view} initialOpen={open} initialManage={manage} />);
  await user.click(screen.getByTestId('mg-card-confirm-ok'));
  expect(mocked.deleteCard).toHaveBeenCalledWith(view.sourceId, 'java-meta');
  await waitFor(() => expect(screen.queryAllByTestId('ls-card')).toHaveLength(2));
  expect(document.querySelector('[data-testid="ls-card"][data-card="java-meta"]')).toBeNull();
  await waitFor(() => expect(screen.getAllByTestId('ls-sec-title').find((title) => title.textContent === view.sections[1]!.title)).toHaveFocus());
});

it('does not show management on pending cards', () => {
  const { view, open } = lesson('lesson-card-menu');
  const pending: LessonView = {
    ...view,
    sections: view.sections.map((section) => ({
      ...section,
      cards: section.cards.map((card) => card.id === 'java-meta' ? { ...card, status: 'pending' } : card),
    })),
  };
  render(<LessonScreen view={pending} initialOpen={open} initialManage={{ kind: 'card-menu', cardId: 'java-meta' } satisfies ManageFrame} />);
  expect(document.querySelector('[data-testid="ls-card"][data-card="java-meta"]')).toBeTruthy();
  expect(screen.queryByTestId('mg-card-manage')).toBeNull();
});

const dialogCases = [
  ['lesson-delete-card', 'mg-card-confirm', 'mg-card-confirm-title', 'mg-card-confirm-body', 'mg-card-confirm-actions', 'mg-confirm-keys'],
  ['library-move-source', 'mg-move', 'mg-move-title', 'mg-move-body', 'mg-move-actions', 'mg-move-keys'],
  ['library-rename-deck', 'mg-rename', 'mg-rename-title', 'mg-rename-body', 'mg-rename-actions', 'mg-rename-keys'],
  ['library-delete-source', 'mg-source-confirm', 'mg-source-confirm-title', 'mg-source-confirm-body', 'mg-source-confirm-actions', 'mg-confirm-keys'],
] as const;

it.each(dialogCases)('S-MG-12 %s exposes modal, title, body, actions and its footer keys hook', (state, dialog, title, body, actionsId, keysId) => {
  const frame = fixtureView(state);
  if (frame.lesson) render(<LessonScreen view={frame.lesson} initialOpen={frame.lessonOpen} initialManage={frame.manage} />);
  else render(<LibraryScreen view={frame.library!} initialManage={frame.manage} />);
  expect(screen.getByTestId('mg-modal')).toBeInTheDocument();
  expect(screen.getByTestId(dialog)).toHaveAttribute('role', 'dialog');
  expect(screen.getByTestId(title)).toBeInTheDocument();
  expect(screen.getByTestId(body)).toBeInTheDocument();
  expect(screen.getByTestId(actionsId)).toBeInTheDocument();
  expect(screen.getByTestId(keysId)).toHaveTextContent(state === 'library-rename-deck' ? t('rename.keys') : t('confirm.keys'));
  expect(screen.queryByTestId('mg-dialog-keys')).toBeNull();
});

it('B-MG-05 treats an empty theme as a rename conflict and disables save', () => {
  const { view } = library('library-rename-deck');
  const withEmpty: LibraryView = {
    ...view,
    decks: [...view.decks, { id: 'deck-empty', name: 'Empty', cards: 0, mastery: 0 }],
  };
  render(<LibraryScreen view={withEmpty} initialManage={{ kind: 'rename-deck', deckId: 'React', name: 'Empty' }} />);
  expect(screen.getByTestId('mg-rename-error')).toHaveTextContent(t('deck.rename.conflict'));
  expect(screen.getByTestId('mg-rename-save')).toHaveAttribute('aria-disabled', 'true');
});

it('B-MG-05 shows a conflict reported by the server', async () => {
  const user = userEvent.setup();
  render(<RenameDeckDialog deck={{ id: 'deck-react', name: 'React', cards: 28, mastery: 22 }}
    otherDeckNames={['Redis']} onClose={vi.fn()}
    onRename={async () => ({ ok: false, reason: 'conflict' })} />);
  const input = screen.getByTestId('mg-rename-input');
  await user.clear(input);
  await user.type(input, 'Redis Arch');
  expect(screen.queryByText(t('deck.rename.conflict'))).toBeNull();
  await user.click(screen.getByTestId('mg-rename-save'));
  expect(await screen.findByText(t('deck.rename.conflict'))).toBeInTheDocument();
});

it('B-MG-13 offers empty themes in creation order and only drops the current one', () => {
  const { view, manage } = library('library-move-source');
  const withEmpty: LibraryView = {
    ...view,
    decks: [...view.decks, { id: 'deck-empty', name: 'Empty', cards: 0, mastery: 0 }],
  };
  render(<LibraryScreen view={withEmpty} initialManage={manage} />);
  const select = screen.getByTestId('mg-move-select') as HTMLSelectElement;
  expect(select).toHaveValue('Redis');
  expect([...select.options].map((option) => option.textContent))
    .toEqual(withEmpty.decks.filter((deck) => deck.id !== 'React').map((deck) => deck.name));
});

it('B-MG-13 disables the move action when the source has no other theme', () => {
  const { view, manage } = library('library-move-source');
  const current = view.groups.find((group) => group.sources.some((row) => row.id === sourceId(manage)))!;
  const single: LibraryView = { ...view, decks: view.decks.filter((deck) => deck.id === current.deck.id) };
  render(<LibraryScreen view={single} initialManage={manage} />);
  expect((screen.getByTestId('mg-move-select') as HTMLSelectElement).options).toHaveLength(0);
  expect(screen.getByTestId('mg-move-ok')).toHaveAttribute('aria-disabled', 'true');
});

it('B-MG-10 submits a valid move dialog with Enter', async () => {
  const user = userEvent.setup();
  const { view, manage } = library('library-move-source');
  render(<LibraryScreen view={view} initialManage={manage} />);
  const select = screen.getByTestId('mg-move-select');
  expect(select).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(mocked.moveSource).toHaveBeenCalledWith(sourceId(manage), 'Redis');
  await waitFor(() => expect(screen.queryByTestId('mg-move')).toBeNull());
});

it('B-MG-11 keeps focus on the manage button and shows a failed pause in the card footer', async () => {
  const user = userEvent.setup();
  mocked.pauseCard.mockResolvedValue({ ok: false, reason: 'failed' });
  const { view, open, manage } = lesson('lesson-card-menu');
  render(<LessonScreen view={view} initialOpen={open} initialManage={manage} />);
  await user.click(screen.getByTestId('mg-card-pause'));
  expect(await screen.findByText(t('card.pause.failed'))).toBeInTheDocument();
  expect(screen.getByTestId('mg-card-manage')).toHaveFocus();
  expect(document.querySelector('[data-testid$="-error"]')).toBeNull();
});

it('B-MG-11 keeps focus on the manage button when resume fails', async () => {
  const user = userEvent.setup();
  mocked.pauseCard.mockResolvedValue({ ok: false, reason: 'failed' });
  const { view, open } = lesson('lesson-card-paused');
  render(<LessonScreen view={view} initialOpen={open} initialManage={{ kind: 'card-menu', cardId: 'java-meta' }} />);
  await user.click(screen.getByTestId('mg-card-resume'));
  expect(await screen.findByText(t('card.resume.failed'))).toBeInTheDocument();
  expect(screen.getByTestId('mg-card-manage')).toHaveFocus();
  expect(document.querySelector('[data-testid$="-error"]')).toBeNull();
});

it('B-MG-11 keeps dialog failures in the dialog as plain text', async () => {
  const user = userEvent.setup();
  mocked.moveSource.mockResolvedValue({ ok: false, reason: 'failed' });
  const moveCase = library('library-move-source');
  const first = render(<LibraryScreen view={moveCase.view} initialManage={moveCase.manage} />);
  await user.click(screen.getByTestId('mg-move-ok'));
  expect(await screen.findByText(t('source.move.failed'))).toBeInTheDocument();
  expect(document.querySelector('[data-testid$="-error"]')).toBeNull();
  first.unmount();

  mocked.deleteSource.mockResolvedValue({ ok: false, reason: 'failed' });
  const deleteCase = library('library-delete-source');
  const second = render(<LibraryScreen view={deleteCase.view} initialManage={deleteCase.manage} />);
  await user.click(screen.getByTestId('mg-source-confirm-ok'));
  expect(await screen.findByText(t('source.delete.failed'))).toBeInTheDocument();
  expect(document.querySelector('[data-testid$="-error"]')).toBeNull();
  second.unmount();

  mocked.deleteCard.mockResolvedValue({ ok: false, reason: 'failed' });
  const cardCase = lesson('lesson-delete-card');
  render(<LessonScreen view={cardCase.view} initialOpen={cardCase.open} initialManage={cardCase.manage} />);
  await user.click(screen.getByTestId('mg-card-confirm-ok'));
  expect(await screen.findByText(t('card.delete.failed'))).toBeInTheDocument();
  expect(document.querySelector('[data-testid$="-error"]')).toBeNull();
});

it('B-MG-10 focuses the next source management after deleting a row', async () => {
  const user = userEvent.setup();
  const deck = { id: 'deck-a', name: 'Theme A', cards: 3, mastery: 0 };
  const view: LibraryView = {
    sourceCount: 3,
    decks: [deck],
    groups: [{ deck, sources: [
      { id: 's1', title: 'S1', kind: 'web', status: 'ready', importedOn: '2026-11-01', cards: 1 },
      { id: 's2', title: 'S2', kind: 'web', status: 'ready', importedOn: '2026-11-02', cards: 1 },
      { id: 's3', title: 'S3', kind: 'web', status: 'ready', importedOn: '2026-11-03', cards: 1 },
    ] }],
  };
  render(<LibraryScreen view={view} initialManage={{ kind: 'delete-source', sourceId: 's3' }} />);
  await user.click(screen.getByTestId('mg-source-confirm-ok'));
  await waitFor(() => expect(screen.queryByTestId('mg-source-confirm')).toBeNull());
  const next = document.querySelector<HTMLElement>('[data-testid="mg-source-row"][data-source-id="s2"]')!;
  await waitFor(() => expect(within(next).getByTestId('mg-source-manage')).toHaveFocus());
});

it('B-MG-10 focuses the running source row itself when the next row has no manage button', async () => {
  const user = userEvent.setup();
  const deck = { id: 'deck-a', name: 'Theme A', cards: 3, mastery: 0 };
  const view: LibraryView = {
    sourceCount: 3,
    decks: [deck],
    groups: [{ deck, sources: [
      { id: 's1', title: 'S1', kind: 'web', status: 'ready', importedOn: '2026-11-01', cards: 1 },
      { id: 's2', title: 'S2', kind: 'pdf', status: 'running', importedOn: '2026-11-02' },
      { id: 's3', title: 'S3', kind: 'web', status: 'ready', importedOn: '2026-11-03', cards: 2 },
    ] }],
  };
  render(<LibraryScreen view={view} initialManage={{ kind: 'delete-source', sourceId: 's3' }} />);
  await user.click(screen.getByTestId('mg-source-confirm-ok'));
  await waitFor(() => expect(screen.queryByTestId('mg-source-confirm')).toBeNull());
  const running = document.querySelector<HTMLElement>('[data-testid="mg-source-row"][data-source-id="s2"]')!;
  expect(within(running).queryByTestId('mg-source-manage')).toBeNull();
  await waitFor(() => expect(within(running).getByTestId('lb-row')).toHaveFocus());
});