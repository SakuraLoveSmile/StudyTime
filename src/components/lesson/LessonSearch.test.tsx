import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/copy/zh-CN';
import type { CardView, LessonView } from '@/lib/view/types';
import { storeReturnContext } from '@/components/search/returnContext';
import { LessonScreen } from './LessonScreen';

const TOKEN_A = 'search_token_unit_0001';
const TOKEN_B = 'search_token_unit_0002';
const TOKEN_C = 'search_token_unit_0003';
const TOKEN_D = 'search_token_unit_0004';

function card(id: string, overrides: Partial<CardView> = {}): CardView {
  return {
    id,
    q: `Question ${id}`,
    one: `Answer ${id}`,
    pts: [`Point ${id}`],
    deep: `Deep ${id}`,
    followups: [],
    status: 'adopted',
    paused: false,
    difficulty: 2,
    level: 0,
    where: { kind: 'section', n: 1, title: 'Section' },
    quote: { before: '', text: 'Quote', after: '', verified: true },
    ...overrides,
  };
}

function lessonView(cards1: CardView[], cards2: CardView[] = []): LessonView {
  const sections = [
    { id: 's1', title: 'First', count: cards1.length, cards: cards1 },
    { id: 's2', title: 'Second', count: cards2.length, cards: cards2 },
  ].filter((section) => section.cards.length > 0);
  const total = cards1.length + cards2.length;
  return {
    sourceId: 'source-1',
    deck: 'Deck',
    title: 'Cache Guide',
    origin: 'example.dev/cache',
    kind: 'web',
    url: 'https://example.dev/cache',
    material: 'article',
    importedOn: '2026-12-01',
    view: 'read',
    summary: ['One', 'Two', 'Three'],
    mastery: { mastered: 0, learning: 0, new: total, total },
    sections,
  };
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/lesson/source-1');
});

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('IF-04 resolved search location', () => {
  it('IF-04 renders the simplified search lesson, marks the exact target and keeps peers collapsed', () => {
    const view = lessonView([card('peer-1', { q: 'Peer cache question' })], [
      card('target', { q: 'Cache question', one: 'Cache answer' }),
      card('peer-2', { q: 'Other cache card', one: 'Other answer' }),
    ]);
    render(<LessonScreen view={view} resolvedSearch={{
      cardId: 'target', token: TOKEN_A, query: 'cache', answerTab: 'one',
    }} />);
    const back = screen.getByTestId('ps-back');
    expect(back).toHaveTextContent(t('search.lesson.back'));
    expect(back).toHaveAttribute('href', '/library');
    expect(back).toHaveAttribute('data-act', 'back');
    expect(within(screen.getByTestId('ls-title')).getAllByTestId('ps-highlight').map((node) => node.textContent)).toEqual(['Cache']);
    expect(screen.queryByTestId('ls-src')).toBeNull();
    expect(screen.queryByTestId('ls-view')).toBeNull();
    expect(screen.queryByTestId('ls-sum')).toBeNull();
    expect(screen.queryByTestId('ls-mast')).toBeNull();

    const toc = screen.getByTestId('ls-toc');
    expect(toc).toHaveTextContent(`Second ${view.sections[1]!.cards.length}`);
    expect(within(toc).getAllByTestId('ls-toc-item')[1]!.className).toContain('active');

    const cards = screen.getAllByTestId('ls-card');
    const target = cards.find((node) => node.getAttribute('data-search-target') === 'true')!;
    expect(target).toHaveAttribute('data-testid', 'ls-card');
    expect(target).toHaveAttribute('data-card', 'target');
    expect(target).toHaveAttribute('data-open', 'true');
    expect(within(target).getByTestId('ps-target-badge')).toHaveTextContent(t('search.lesson.located'));
    expect(within(target).getByTestId('ls-card-head')).toHaveTextContent(t('search.lesson.collapse'));
    expect(within(target).getByTestId('ls-card-q').querySelectorAll('[data-testid="ps-highlight"]')).toHaveLength(1);
    const targetBody = within(target).getByTestId('ls-card-body');
    expect(targetBody).toBeVisible();
    expect(targetBody).toHaveTextContent('Cache answer');
    expect(targetBody.querySelectorAll('[data-testid="ps-highlight"]').length).toBeGreaterThan(0);
    expect(within(target).queryByTestId('an-tabs')).toBeNull();
    expect(within(target).queryByTestId('an-fu')).toBeNull();
    expect(within(target).queryByTestId('ls-srcbtn')).toBeNull();
    expect(within(target).queryByTestId('mg-card-manage')).toBeNull();
    expect(cards.filter((node) => node.getAttribute('data-search-target') === 'true')).toHaveLength(1);
    expect(cards.filter((node) => node.getAttribute('data-open') === 'true')).toHaveLength(1);

    const peers = cards.filter((node) => node.getAttribute('data-search-target') !== 'true');
    expect(peers).toHaveLength(2);
    for (const peer of peers) {
      expect(peer).toHaveAttribute('data-open', 'false');
      expect(within(peer).getByTestId('ls-card-head')).toHaveTextContent(t('search.lesson.expand'));
      expect(within(peer).getByTestId('ls-card-body')).not.toBeVisible();
      expect(within(peer).queryByTestId('ps-highlight')).toBeNull();
      expect(within(peer).queryByTestId('ps-target-badge')).toBeNull();
    }
    expect(screen.getByTestId('ps-located')).toHaveTextContent(t('search.lesson.position', { index: 2 }));
    const sections = screen.getAllByTestId('ls-sec');
    expect(within(sections[1]!).getByTestId('ps-located')).toBeInTheDocument();
  });

  it('IF-04 renders the answer tab content directly and maps deep highlights across inline code nodes', () => {
    const view = lessonView([
      card('target', {
        q: 'Code card',
        one: 'Plain answer',
        pts: ['Point cache'],
        deep: 'run `useCache` now',
      }),
    ]);
    const { unmount } = render(<LessonScreen view={view} resolvedSearch={{
      cardId: 'target', token: TOKEN_A, query: 'useCache now', answerTab: 'pts',
    }} />);
    expect(screen.queryByRole('tablist')).toBeNull();
    const ptsBody = screen.getByTestId('ls-card-body');
    expect(ptsBody).toHaveTextContent('Point cache');
    expect(ptsBody.querySelectorAll('li')).toHaveLength(1);
    expect(ptsBody).not.toHaveTextContent('useCache');
    expect(screen.queryByTestId('ps-highlight')).toBeNull();
    expect(screen.getByTestId('ps-located')).toHaveTextContent(t('search.lesson.position', { index: 1 }));
    unmount();

    const deepView = lessonView([
      card('target', { q: 'Code card', one: 'Plain answer', pts: [], deep: 'run `useCache` now' }),
    ]);
    render(<LessonScreen key="deep" view={deepView} resolvedSearch={{
      cardId: 'target', token: TOKEN_B, query: 'useCache now', answerTab: 'deep',
    }} />);
    const pane = screen.getByTestId('ls-card-body');
    expect(pane).toHaveTextContent('run useCache now');
    const code = pane.querySelector('code');
    expect(code).not.toBeNull();
    expect(code!.textContent).toBe('useCache');
    expect(within(code as HTMLElement).getByTestId('ps-highlight')).toHaveTextContent('useCache');
    expect(within(pane).getAllByTestId('ps-highlight').map((node) => node.textContent)).toContain('now');
  });

  it('IF-04 keeps target state across collapse and re-expand', () => {
    const view = lessonView([card('target', { q: 'Cache question', one: 'Cache answer' })]);
    render(<LessonScreen view={view} resolvedSearch={{
      cardId: 'target', token: TOKEN_A, query: 'cache', answerTab: 'one',
    }} />);
    const head = screen.getByTestId('ls-card-head');
    head.focus();
    fireEvent.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    expect(head).toHaveTextContent(t('search.lesson.expand'));
    expect(screen.getByTestId('ps-target-badge')).toBeInTheDocument();
    expect(screen.getByTestId('ls-card-body')).not.toBeVisible();
    fireEvent.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'true');
    expect(head).toHaveTextContent(t('search.lesson.collapse'));
    expect(screen.getByTestId('ls-card-body')).toBeVisible();
    expect(screen.getByTestId('ps-target-badge')).toBeInTheDocument();
    expect(screen.getByTestId('ps-located')).toBeInTheDocument();
    expect(head).toHaveFocus();
  });
});

describe('IF-04 tab context resolution', () => {
  it('IF-04 resolves a matching tab token client-side and rejects mismatched or missing tokens', async () => {
    const view = lessonView([card('target', { q: 'Cache question', one: 'Cache answer' })]);
    storeReturnContext(TOKEN_C, {
      query: 'cache',
      targetSourceId: 'source-1',
      targetCardId: 'target',
      filterSourceId: null,
      answerTab: 'one',
      scrollY: 0,
    });
    const { unmount } = render(<LessonScreen view={view} searchCandidate={{ cardId: 'target', token: TOKEN_C, eligible: true }} />);
    await waitFor(() => expect(screen.getByTestId('ps-back')).toBeInTheDocument());
    expect(screen.getByTestId('ls-card')).toHaveAttribute('data-search-target', 'true');

    unmount();
    const { container } = render(<LessonScreen view={view} searchCandidate={{ cardId: 'target', token: TOKEN_C, eligible: false }} />);
    await waitFor(() => expect(container.querySelector('[data-testid="ps-back"]')).toBeNull());
  });

  it('IF-04 keeps the normal lesson chrome when the token is absent or bound elsewhere', async () => {
    const view = lessonView([card('target', { q: 'Cache question', one: 'Cache answer' })]);
    render(<LessonScreen view={view} searchCandidate={{ cardId: 'other', token: TOKEN_D, eligible: true }} />);
    await waitFor(() => expect(screen.queryByTestId('ps-back')).toBeNull());
    expect(screen.getByTestId('ls-title')).toHaveTextContent('Cache Guide');
    expect(screen.getByTestId('ls-src')).toBeInTheDocument();
    expect(screen.getByTestId('ls-view')).toBeInTheDocument();
    expect(screen.getByTestId('ls-sum')).toBeInTheDocument();
    expect(screen.getByTestId('ls-mast')).toBeInTheDocument();
    expect(screen.getByTestId('ls-card')).not.toHaveAttribute('data-search-target');
    expect(screen.queryByTestId('ps-target-badge')).toBeNull();
  });
});
