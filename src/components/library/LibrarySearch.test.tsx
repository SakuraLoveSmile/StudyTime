import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/copy/zh-CN';
import type { SearchHit } from '@/lib/search/types';
import { readReturnContext, storeReturnContext } from '@/components/search/returnContext';
import { LibrarySearch } from './LibrarySearch';

function hit(overrides: Partial<SearchHit> = {}): SearchHit {
  return {
    cardId: 'c1',
    sourceId: 's1',
    sourceTitle: 'Source One',
    sourceKind: 'web',
    sourceImportedAt: '2026-12-10T09:00:00.000Z',
    title: 'Cache pattern',
    excerpt: 'Cache answer',
    answerTab: 'one',
    ...overrides,
  };
}

function jsonResponse(hits: SearchHit[], status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => ({ hits }) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('scrollTo', vi.fn());
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/library');
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/library');
});

function renderSearch(children: React.ReactNode = <div data-testid="library-content" />) {
  return render(<LibrarySearch>{children}</LibrarySearch>);
}

describe('S-01/S-03 search form and results', () => {
  it('S-01 renders the search landmark after the heading with hidden clear, spinner and live region', () => {
    renderSearch();
    expect(screen.getByRole('search', { name: t('search.region') })).toHaveAttribute('data-testid', 'ps-form');
    const input = screen.getByTestId('ps-input');
    expect(input).toHaveAccessibleName(t('search.label'));
    expect(input).toHaveAttribute('placeholder', t('search.placeholder'));
    expect(screen.getByTestId('ps-clear')).not.toBeVisible();
    expect(screen.getByTestId('ps-submit')).toHaveTextContent(t('search.submit'));
    expect(screen.getByTestId('ps-loading')).not.toBeVisible();
    expect(screen.getByTestId('ps-live')).toHaveTextContent('');
    expect(screen.getByTestId('library-content')).toBeVisible();

    fireEvent.change(input, { target: { value: 'abc' } });
    expect(screen.getByTestId('ps-clear')).toBeVisible();
    expect(screen.getByTestId('ps-submit')).toHaveTextContent(t('search.loading'));
    expect(screen.getByTestId('ps-loading')).toBeVisible();
    expect(screen.getByTestId('ps-live')).toHaveTextContent(t('search.loading'));
  });

  it('S-03 renders result rows with literal highlights, counts and source options', async () => {
    fetchMock.mockResolvedValue(jsonResponse([
      hit({ cardId: 'c1', title: 'Cache pattern', excerpt: 'Cache answer', sourceTitle: 'Redis Cache' }),
      hit({ cardId: 'c2', sourceId: 's2', sourceTitle: 'HTTP Notes', title: 'Header cache', excerpt: 'Other', answerTab: 'pts' }),
      hit({ cardId: 'c3', sourceId: 's2', sourceTitle: 'HTTP Notes', title: 'Third', excerpt: 'Third', answerTab: 'deep' }),
    ]));
    renderSearch();
    fireEvent.change(screen.getByTestId('ps-input'), { target: { value: 'cache' } });
    const rows = await screen.findAllByTestId('ps-row');
    expect(rows).toHaveLength(3);
    expect(screen.getByTestId('ps-results-title')).toHaveTextContent(t('search.results'));
    expect(screen.getByTestId('ps-count')).toHaveTextContent(t('search.cardCount', { count: 3 }));
    expect(screen.getByTestId('ps-keys')).toBeInTheDocument();
    expect(screen.queryByTestId('library-content')).toBeNull();
    expect(rows[0]).toHaveAttribute('data-act', 'open');
    expect(rows[0]).toHaveAttribute('data-card', 'c1');
    expect(rows[0]).toHaveAttribute('href', '/lesson/s1?card=c1');
    expect(within(rows[0]).getByTestId('ps-row-title')).toHaveTextContent('Cache pattern');
    expect(within(rows[0]).getByTestId('ps-row-answer')).toHaveTextContent('Cache answer');
    expect(within(rows[0]).getByTestId('ps-row-source')).toHaveTextContent('Redis Cache');
    const marks = within(rows[0]).getAllByTestId('ps-highlight');
    expect(marks.map((mark) => mark.textContent)).toEqual(['Cache', 'Cache', 'Cache']);
    expect(within(rows[1]).queryByTestId('ps-highlight')).not.toBeNull();

    const options = screen.getAllByTestId('ps-filter-option');
    expect(options[0]).toHaveAttribute('data-source', '');
    expect(options[0]).toHaveTextContent(t('search.allSources'));
    expect(options[0]).toHaveTextContent('3');
    expect(options[1]).toHaveAttribute('data-source', 'Redis Cache');
    expect(options[1]).toHaveTextContent('1');
    expect(options[2]).toHaveTextContent('2');
    expect(screen.getByTestId('ps-filter-title')).toHaveTextContent(t('search.sourceFilter'));
    expect(screen.getByTestId('ps-filter')).toHaveTextContent(t('search.sourceCount', { count: 2 }));
    expect(screen.getByTestId('ps-filter-select')).toHaveAttribute('data-key', 'source');
    expect(screen.getByTestId('ps-filter-select')).toHaveAttribute('aria-label', t('search.sourceFilter'));
    expect(screen.getByTestId('ps-form')).toBeVisible();
  });

  it('B-04 filters by stable source ID without refetching and resets scope with focus', async () => {
    fetchMock.mockResolvedValue(jsonResponse([
      hit({ cardId: 'c1', sourceId: 's1', sourceTitle: 'Same', sourceKind: 'pdf', sourceImportedAt: '2026-12-10T09:00:00.000Z' }),
      hit({ cardId: 'c2', sourceId: 's2', sourceTitle: 'Same', sourceKind: 'text', sourceImportedAt: '2026-12-10T09:00:30.000Z' }),
    ]));
    renderSearch();
    fireEvent.change(screen.getByTestId('ps-input'), { target: { value: 'cache' } });
    await screen.findAllByTestId('ps-row');
    const options = screen.getAllByTestId('ps-filter-option');
    const labels = options.slice(1).map((option) => option.getAttribute('data-source'));
    expect(labels[0]).not.toBe(labels[1]);
    expect(labels[0]).toContain('Same');
    expect(labels[0]).toContain(t('source.kind.pdf'));
    expect(labels[1]).toContain(t('source.kind.text'));

    fireEvent.click(options[1]!);
    expect(screen.getAllByTestId('ps-row').map((row) => row.getAttribute('data-card'))).toEqual(['c1']);
    expect(screen.getByTestId('ps-count')).toHaveTextContent(t('search.cardCount', { count: 1 }));
    expect(screen.getByTestId('ps-scope')).toHaveTextContent(String(labels[0]));
    expect(screen.getByTestId('ps-input')).toHaveValue('cache');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByTestId('ps-filter-select'), { target: { value: 's2' } });
    expect(screen.getAllByTestId('ps-row').map((row) => row.getAttribute('data-card'))).toEqual(['c2']);
    expect(screen.getByTestId('ps-count')).toHaveTextContent(t('search.cardCount', { count: 1 }));

    fireEvent.click(screen.getByTestId('ps-reset'));
    expect(screen.getAllByTestId('ps-row')).toHaveLength(2);
    expect(screen.queryByTestId('ps-scope')).toBeNull();
    expect(screen.getByTestId('ps-input')).toHaveValue('cache');
    expect(options[0]).toHaveFocus();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('B-01/P1-05 request state machine', () => {
  it('B-01 debounces typing and manual submit skips debounce while repeating the same request', async () => {
    const pending = deferred<ReturnType<typeof jsonResponse>>();
    fetchMock.mockReturnValue(pending.promise);
    renderSearch();
    const input = screen.getByTestId('ps-input');
    fireEvent.change(input, { target: { value: 'cache' } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), { timeout: 1000 });
    expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body))).toEqual({ query: 'cache' });
    expect(screen.getByTestId('ps-submit')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('ps-live')).toHaveTextContent(t('search.loading'));

    fireEvent.submit(screen.getByTestId('ps-form'));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve(jsonResponse([hit()]));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(await screen.findByTestId('ps-row')).toHaveAttribute('data-card', 'c1');
    expect(screen.getByTestId('ps-submit')).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByTestId('ps-live')).toHaveTextContent('');
  });

  it('B-01 a different manual submit supersedes the in-flight request', async () => {
    const first = deferred<ReturnType<typeof jsonResponse>>();
    const second = deferred<ReturnType<typeof jsonResponse>>();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    renderSearch();
    const input = screen.getByTestId('ps-input');
    fireEvent.change(input, { target: { value: 'one' } });
    fireEvent.submit(screen.getByTestId('ps-form'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.change(input, { target: { value: 'two' } });
    fireEvent.submit(screen.getByTestId('ps-form'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String((fetchMock.mock.calls[1]![1] as RequestInit).body))).toEqual({ query: 'two' });

    await act(async () => {
      second.resolve(jsonResponse([hit({ cardId: 'c2', title: 'two' })]));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect((await screen.findAllByTestId('ps-row')).map((row) => row.getAttribute('data-card'))).toEqual(['c2']);
    await act(async () => {
      first.resolve(jsonResponse([hit({ cardId: 'c1', title: 'one' })]));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getAllByTestId('ps-row').map((row) => row.getAttribute('data-card'))).toEqual(['c2']);
  });

  it('B-01 IME composition does not enqueue or submit until composition ends', async () => {
    fetchMock.mockResolvedValue(jsonResponse([hit()]));
    renderSearch();
    const input = screen.getByTestId('ps-input');
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'composing' } });
    await new Promise((resolve) => setTimeout(resolve, 320));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.submit(screen.getByTestId('ps-form'));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.compositionEnd(input);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), { timeout: 1000 });
    expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body))).toEqual({ query: 'composing' });
  });

  it('B-02 clears and ignores a late response; blank input restores library groups', async () => {
    const late = deferred<ReturnType<typeof jsonResponse>>();
    fetchMock.mockReturnValue(late.promise);
    renderSearch();
    const input = screen.getByTestId('ps-input');
    fireEvent.change(input, { target: { value: 'first' } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), { timeout: 1000 });
    fireEvent.click(screen.getByTestId('ps-clear'));
    expect(screen.getByTestId('library-content')).toBeVisible();
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    await act(async () => {
      late.resolve(jsonResponse([hit()]));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByTestId('ps-row')).toBeNull();
    expect(screen.getByTestId('library-content')).toBeVisible();
  });

  it('B-05 empty selects the query, error keeps it and retry starts a fresh request', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([])).mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(jsonResponse([hit()]));
    renderSearch();
    const input = screen.getByTestId('ps-input');
    fireEvent.change(input, { target: { value: 'missing' } });
    await screen.findByTestId('ps-empty');
    expect(screen.getByTestId('ps-empty')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('ps-empty-title')).toHaveTextContent(t('search.empty.title'));
    expect(screen.getByTestId('ps-empty-body')).toHaveTextContent(t('search.empty.body', { query: 'missing' }));
    expect(screen.queryByTestId('ps-list')).toBeNull();
    fireEvent.click(screen.getByTestId('ps-recovery'));
    expect(input).toHaveFocus();

    fireEvent.change(input, { target: { value: 'error' } });
    await screen.findByTestId('ps-empty');
    await waitFor(() => expect(screen.getByTestId('ps-empty')).toHaveAttribute('data-state', 'error'));
    expect(screen.getByTestId('ps-empty-title')).toHaveTextContent(t('search.error.title'));
    expect(screen.getByTestId('ps-empty-body')).toHaveTextContent(t('search.error.body'));
    expect(input).toHaveValue('error');
    fireEvent.click(screen.getByTestId('ps-recovery'));
    expect(await screen.findByTestId('ps-row')).toHaveAttribute('data-card', 'c1');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('B-05 pending hides stale empty/error actions and prevents them acting on a new draft', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([]));
    const next = deferred<ReturnType<typeof jsonResponse>>();
    fetchMock.mockReturnValueOnce(next.promise);
    renderSearch();
    const input = screen.getByTestId('ps-input');
    fireEvent.change(input, { target: { value: 'none' } });
    await screen.findByTestId('ps-empty');
    fireEvent.change(input, { target: { value: 'next' } });
    expect(screen.queryByTestId('ps-empty')).toBeNull();
    expect(screen.getByTestId('library-content')).toBeVisible();
    expect(screen.queryByTestId('ps-recovery')).toBeNull();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), { timeout: 1000 });
    await act(async () => {
      next.resolve(jsonResponse([hit({ cardId: 'c2', title: 'next' })]));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(await screen.findByTestId('ps-row')).toHaveAttribute('data-card', 'c2');
  });

  it('B-03 keyboard arrows move between input and rows, Escape restores and focuses input', async () => {
    fetchMock.mockResolvedValue(jsonResponse([hit({ cardId: 'c1' }), hit({ cardId: 'c2', title: 'Second' })]));
    renderSearch();
    const input = screen.getByTestId('ps-input');
    fireEvent.change(input, { target: { value: 'cache' } });
    const rows = await screen.findAllByTestId('ps-row');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(rows[0]).toHaveFocus();
    fireEvent.keyDown(rows[0]!, { key: 'ArrowUp' });
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(rows[0]!, { key: 'ArrowDown' });
    expect(rows[1]).toHaveFocus();
    fireEvent.keyDown(rows[1]!, { key: 'ArrowDown' });
    expect(rows[1]).toHaveFocus();
    fireEvent.keyDown(rows[1]!, { key: 'Escape' });
    expect(input).toHaveFocus();
    expect(input).toHaveValue('');
    expect(screen.getByTestId('library-content')).toBeVisible();
  });

  it('B-06 keeps prior results while pending and restores saved context', async () => {
    const token = ['unit-test', 'return', 'token', '0001'].join('-');
    storeReturnContext(token, {
      query: 'cache',
      targetSourceId: 's1',
      targetCardId: 'c2',
      filterSourceId: 's1',
      answerTab: 'one',
      scrollY: 42,
    });
    fetchMock.mockResolvedValue(jsonResponse([
      hit({ cardId: 'c1', sourceId: 's1' }),
      hit({ cardId: 'c2', sourceId: 's1', title: 'Second' }),
      hit({ cardId: 'c3', sourceId: 's2', sourceTitle: 'Other' }),
    ]));
    renderSearch();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), { timeout: 1000 });
    const rows = await screen.findAllByTestId('ps-row');
    expect(rows.map((row) => row.getAttribute('data-card'))).toEqual(['c1', 'c2']);
    expect(screen.getByTestId('ps-scope')).toBeInTheDocument();
    await waitFor(() => expect(rows[1]).toHaveFocus());
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 42));
    expect(readReturnContext(token)?.query).toBe('cache');
  });
});
