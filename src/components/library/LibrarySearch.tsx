'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { KeyCap } from '@/components/ui/KeyCap';
import { HighlightedText } from '@/components/search/HighlightedText';
import { SearchArt } from '@/components/search/SearchArt';
import {
  newSearchToken,
  readReturnContext,
  storeReturnContext,
  takePendingReturnToken,
} from '@/components/search/returnContext';
import { t } from '@/copy/zh-CN';
import { searchSourceOptions } from '@/lib/derive/search';
import { literalTokens } from '@/lib/search/match';
import type { SearchHit, SearchSourceKind, SearchSourceOption } from '@/lib/search/types';
import type { SearchFrameView } from '@/lib/view/types';
import styles from './LibrarySearch.module.css';

interface Committed {
  query: string;
  hits: SearchHit[];
  options: SearchSourceOption[];
  state: 'results' | 'empty' | 'error';
}

interface RestoreAction {
  filterSourceId: string | null;
  cardId: string;
  scrollY: number;
}

const DEBOUNCE_MS = 260;
const ANSWER_TABS = new Set(['one', 'pts', 'deep']);
const SOURCE_KINDS = new Set<SearchSourceKind>(['web', 'pdf', 'text']);

function isSearchHit(value: unknown): value is SearchHit {
  if (!value || typeof value !== 'object') return false;
  const hit = value as Record<string, unknown>;
  return typeof hit.cardId === 'string'
    && typeof hit.sourceId === 'string'
    && typeof hit.sourceTitle === 'string'
    && typeof hit.sourceKind === 'string'
    && SOURCE_KINDS.has(hit.sourceKind as SearchSourceKind)
    && typeof hit.sourceImportedAt === 'string'
    && typeof hit.title === 'string'
    && typeof hit.excerpt === 'string'
    && typeof hit.answerTab === 'string'
    && ANSWER_TABS.has(hit.answerTab);
}

function isSearchResponse(value: unknown): value is { hits: SearchHit[] } {
  if (!value || typeof value !== 'object') return false;
  const hits = (value as { hits?: unknown }).hits;
  return Array.isArray(hits) && hits.every(isSearchHit);
}

function initialCommitted(frame?: SearchFrameView): Committed | null {
  if (!frame || frame.query === null) return null;
  return {
    query: frame.query,
    hits: frame.hits,
    options: searchSourceOptions(frame.hits),
    state: frame.resultState,
  };
}

function isNarrowFilter(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') return window.matchMedia('(max-width: 1000px)').matches;
  return window.innerWidth <= 1000;
}

function SearchIcon() {
  return <svg className={styles.icon} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="10.7" cy="10.7" r="6.4" /><path d="m16 16 4.3 4.3" /></svg>;
}

function CloseIcon() {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>;
}

function ChevronIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg>;
}

function BookIcon() {
  return <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.15" aria-hidden="true"><path d="M1 3q3-1 7 1 4-2 7-1v10q-3-1-7 1-4-2-7-1V3ZM8 4v10" /></svg>;
}

function SearchResultRow({ hit, query, tokens, filterSourceId }: {
  hit: SearchHit;
  query: string;
  tokens: readonly string[];
  filterSourceId: string | null;
}) {
  const router = useRouter();
  const href = `/lesson/${encodeURIComponent(hit.sourceId)}?card=${encodeURIComponent(hit.cardId)}`;
  const onOpen = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const token = newSearchToken();
    storeReturnContext(token, {
      query,
      targetSourceId: hit.sourceId,
      targetCardId: hit.cardId,
      filterSourceId,
      answerTab: hit.answerTab,
      scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
    });
    event.preventDefault();
    router.push(`${href}&token=${encodeURIComponent(token)}`);
  };
  return <li>
    <Link href={href} className={styles.hit} data-testid="ps-row" data-act="open" data-card={hit.cardId} onClick={onOpen}>
      <span className={styles.qCopy}>
        <strong data-testid="ps-row-title"><HighlightedText text={hit.title} tokens={tokens} /></strong>
        <span className={styles.excerpt} data-testid="ps-row-answer"><HighlightedText text={hit.excerpt} tokens={tokens} /></span>
        <span className={styles.src} data-testid="ps-row-source"><BookIcon /><span><HighlightedText text={hit.sourceTitle} tokens={tokens} /></span></span>
      </span>
      <ChevronIcon />
    </Link>
  </li>;
}

export function LibrarySearch({ children, frameState }: { children?: ReactNode; frameState?: SearchFrameView }) {
  const frameMode = frameState !== undefined;
  const [draft, setDraft] = useState(frameState?.draft ?? '');
  const [committed, setCommitted] = useState<Committed | null>(() => initialCommitted(frameState));
  const [scopeSourceId, setScopeSourceId] = useState<string | null>(frameState?.filterSourceId ?? null);
  const [pending, setPending] = useState(frameState?.pending ?? false);
  const [restoreAction, setRestoreAction] = useState<RestoreAction | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const desktopAllRef = useRef<HTMLButtonElement>(null);
  const mountedRef = useRef(true);
  const composingRef = useRef(false);
  const generationRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<{ signature: string } | null>(null);
  const restoreTokenRef = useRef<string | null>(null);

  const executeRequest = useCallback(async (value: string, generation: number, restore: RestoreAction | null) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const signature = literalTokens(value).join('\u0000');
    inFlightRef.current = { signature };
    if (mountedRef.current) setPending(true);
    let failure = false;
    let hits: SearchHit[] | null = null;
    try {
      const response = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: value }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('search request failed');
      const payload: unknown = await response.json();
      if (!isSearchResponse(payload)) throw new Error('search response invalid');
      hits = payload.hits;
    } catch {
      if (controller.signal.aborted || generation !== generationRef.current || !mountedRef.current) return;
      failure = true;
    }
    if (generation !== generationRef.current || !mountedRef.current) return;
    if (controllerRef.current === controller) controllerRef.current = null;
    if (inFlightRef.current?.signature === signature) inFlightRef.current = null;
    setPending(false);
    if (failure || hits === null) {
      setCommitted({ query: value.trim(), hits: [], options: [], state: 'error' });
      setScopeSourceId(null);
      if (restore) setRestoreAction(restore);
      return;
    }
    const options = searchSourceOptions(hits);
    const nextScope = restore?.filterSourceId && options.some((option) => option.sourceId === restore.filterSourceId)
      ? restore.filterSourceId
      : null;
    setCommitted({ query: value.trim(), hits, options, state: hits.length > 0 ? 'results' : 'empty' });
    setScopeSourceId(nextScope);
    if (restore) setRestoreAction({ ...restore, filterSourceId: nextScope });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      controllerRef.current?.abort();
      controllerRef.current = null;
      generationRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (frameMode) return;
    const token = restoreTokenRef.current ?? takePendingReturnToken();
    if (!token) return;
    restoreTokenRef.current = token;
    const context = readReturnContext(token);
    if (!context) {
      restoreTokenRef.current = null;
      return;
    }
    const generation = ++generationRef.current;
    setDraft(context.query);
    setCommitted(null);
    setScopeSourceId(null);
    setPending(true);
    const restore: RestoreAction = {
      filterSourceId: context.filterSourceId,
      cardId: context.targetCardId,
      scrollY: context.scrollY,
    };
    void executeRequest(context.query, generation, restore);
  }, [frameMode, executeRequest]);

  useEffect(() => {
    if (!restoreAction) return;
    const action = restoreAction;
    const frame = requestAnimationFrame(() => {
      if (!mountedRef.current) return;
      if (typeof window.scrollTo === 'function') window.scrollTo(0, action.scrollY);
      const rows = rootRef.current?.querySelectorAll<HTMLElement>('[data-testid="ps-row"]') ?? [];
      const target = [...rows].find((row) => row.dataset.card === action.cardId);
      if (target) target.focus({ preventScroll: true });
      else inputRef.current?.focus({ preventScroll: true });
      setRestoreAction(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [restoreAction, committed]);

  const options = committed?.options ?? [];
  const hits = committed?.state === 'results' ? committed.hits : [];
  const activeSourceId = scopeSourceId !== null && options.some((option) => option.sourceId === scopeSourceId)
    ? scopeSourceId
    : null;
  const activeOption = activeSourceId ? options.find((option) => option.sourceId === activeSourceId) ?? null : null;
  const activeLabel = activeOption?.label ?? null;
  const visibleHits = activeSourceId ? hits.filter((hit) => hit.sourceId === activeSourceId) : hits;
  const tokens = useMemo(() => (committed?.state === 'results' ? literalTokens(committed.query) : []), [committed]);

  const resetFocusRef = useRef(false);
  useEffect(() => {
    if (!resetFocusRef.current) return;
    resetFocusRef.current = false;
    const target = isNarrowFilter() ? selectRef.current : desktopAllRef.current;
    target?.focus({ preventScroll: true });
  }, [scopeSourceId]);

  function cancelTimer() {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function abortActive() {
    cancelTimer();
    controllerRef.current?.abort();
    controllerRef.current = null;
    inFlightRef.current = null;
  }

  function resetToEntry(focusInput: boolean) {
    abortActive();
    generationRef.current += 1;
    setPending(false);
    setCommitted(null);
    setScopeSourceId(null);
    setRestoreAction(null);
    setDraft('');
    if (focusInput) inputRef.current?.focus();
  }

  function schedule(value: string) {
    abortActive();
    const generation = ++generationRef.current;
    if (!value.trim()) {
      setPending(false);
      setCommitted(null);
      setScopeSourceId(null);
      setRestoreAction(null);
      return;
    }
    setPending(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (generation !== generationRef.current || !mountedRef.current) return;
      void executeRequest(value, generation, null);
    }, DEBOUNCE_MS);
  }

  function submit(value: string) {
    if (composingRef.current) return;
    if (!value.trim()) {
      resetToEntry(true);
      return;
    }
    const signature = literalTokens(value).join('\u0000');
    if (inFlightRef.current?.signature === signature && controllerRef.current && !controllerRef.current.signal.aborted) return;
    abortActive();
    const generation = ++generationRef.current;
    setPending(true);
    void executeRequest(value, generation, null);
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const value = event.currentTarget.value;
    setDraft(value);
    if (composingRef.current || (event.nativeEvent as InputEvent).isComposing) return;
    schedule(value);
  }

  function handleCompositionStart() {
    composingRef.current = true;
    abortActive();
    generationRef.current += 1;
    setPending(false);
  }

  function handleCompositionEnd(event: React.CompositionEvent<HTMLInputElement>) {
    composingRef.current = false;
    const value = event.currentTarget.value;
    setDraft(value);
    schedule(value);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (composingRef.current) return;
    submit(draft);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    const isInput = target === inputRef.current;
    const row = target.closest<HTMLElement>('[data-testid="ps-row"]');
    const usingComposition = composingRef.current || (event.nativeEvent as KeyboardEvent).isComposing;
    if (usingComposition) {
      if (event.key === 'Enter' && isInput) event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && (isInput || row)) {
      event.preventDefault();
      resetToEntry(true);
      return;
    }
    if (!(isInput || row) || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    const rows = [...(rootRef.current?.querySelectorAll<HTMLElement>('[data-testid="ps-row"]') ?? [])];
    if (rows.length === 0) return;
    event.preventDefault();
    const currentIndex = row ? rows.indexOf(row) : -1;
    const nextIndex = currentIndex + (event.key === 'ArrowDown' ? 1 : -1);
    if (nextIndex < 0) inputRef.current?.focus();
    else rows[Math.min(rows.length - 1, nextIndex)]?.focus();
  }

  function chooseSource(sourceId: string | null, reset: boolean) {
    setScopeSourceId(sourceId);
    if (reset) resetFocusRef.current = true;
  }

  function retry() {
    if (!committed || committed.state !== 'error' || pending) return;
    const value = committed.query;
    abortActive();
    const generation = ++generationRef.current;
    setPending(true);
    void executeRequest(value, generation, null);
    inputRef.current?.focus();
  }

  function editQuery() {
    inputRef.current?.focus();
    inputRef.current?.select();
  }

  const results = <section className={styles.resultsGrid} data-testid="ps-results">
    <div className={styles.resultsMain}>
      <div className={styles.listHead}>
        <h2 className={styles.resultsTitle} data-testid="ps-results-title">
          {t('search.results')}
          <span role="status" className={styles.total} data-testid="ps-count">{t('search.cardCount', { count: visibleHits.length })}</span>
        </h2>
        <span className={styles.keyHelp} data-testid="ps-keys"><KeyCap>↑</KeyCap><KeyCap>↓</KeyCap> {t('search.keys.select')}　<KeyCap>↵</KeyCap> {t('search.keys.open')}</span>
        <label className={styles.compact} data-testid="ps-filter-compact">
          <select ref={selectRef} data-testid="ps-filter-select" data-key="source" aria-label={t('search.sourceFilter')}
            value={activeSourceId ?? ''} onChange={(event) => chooseSource(event.currentTarget.value || null, false)}>
            <option value="">{t('search.allSources')}</option>
            {options.map((option) => <option key={option.sourceId} value={option.sourceId}>{option.label}</option>)}
          </select>
        </label>
      </div>
      {activeLabel && <p className={styles.scope} data-testid="ps-scope">
        <span>{activeLabel}</span>
        <button type="button" className={styles.scopeReset} data-testid="ps-reset" data-act="reset" onClick={() => chooseSource(null, true)}>{t('search.resetScope')}</button>
      </p>}
      <ul className={styles.qList} data-testid="ps-list">
        {visibleHits.map((hit) => <SearchResultRow key={hit.cardId} hit={hit} query={committed?.query ?? ''} tokens={tokens} filterSourceId={activeSourceId} />)}
      </ul>
    </div>
    <aside className={styles.facets} data-testid="ps-filter">
      <SearchArt />
      <div className={styles.facetTitle}>
        <h2 data-testid="ps-filter-title">{t('search.sourceFilter')}</h2>
        <span className={styles.sourceCount}>{t('search.sourceCount', { count: options.length })}</span>
      </div>
      <div className={styles.options}>
        <button type="button" ref={desktopAllRef} className={styles.facet} data-testid="ps-filter-option" data-act="facet"
          data-source="" aria-pressed={activeSourceId === null} onClick={() => chooseSource(null, false)}>
          <span>{t('search.allSources')}</span><span>{hits.length}</span>
        </button>
        {options.map((option) => <button key={option.sourceId} type="button" className={styles.facet} data-testid="ps-filter-option"
          data-act="facet" data-source={option.label} data-source-id={option.sourceId}
          aria-pressed={activeSourceId === option.sourceId} onClick={() => chooseSource(option.sourceId, false)}>
          <span>{option.label}</span><span>{option.count}</span>
        </button>)}
      </div>
    </aside>
  </section>;

  const message = committed && (committed.state === 'empty' || committed.state === 'error') ? <section className={styles.message}
    data-testid="ps-empty" data-state={committed.state === 'error' ? 'error' : 'empty'} role="status">
    <div className={styles.messageArt}><SearchArt /></div>
    <h2 data-testid="ps-empty-title">{t(committed.state === 'error' ? 'search.error.title' : 'search.empty.title')}</h2>
    <p className={styles.messageBody} data-testid="ps-empty-body">
      {committed.state === 'error' ? t('search.error.body') : t('search.empty.body', { query: committed.query })}
    </p>
    {committed.state === 'error'
      ? <Button variant="ghost" className={styles.recovery} data-testid="ps-recovery" data-act="retry" onClick={retry}>{t('search.error.retry')}</Button>
      : <Button variant="ghost" className={styles.recovery} data-testid="ps-recovery" data-act="edit" onClick={editQuery}>{t('search.empty.edit')}</Button>}
  </section> : null;

  let body: ReactNode;
  if (pending) {
    body = committed?.state === 'results' ? results : <div className={styles.normal}>{children}</div>;
  } else if (committed) {
    body = committed.state === 'results' ? results : message;
  } else {
    body = <div className={styles.normal}>{children}</div>;
  }

  return <div className={styles.root} ref={rootRef} onKeyDown={handleKeyDown}>
    <form className={styles.form} role="search" aria-label={t('search.region')} data-testid="ps-form" onSubmit={handleSubmit}>
      <SearchIcon />
      <input ref={inputRef} className={styles.input} data-testid="ps-input" aria-label={t('search.label')}
        placeholder={t('search.placeholder')} value={draft} onChange={handleChange}
        onCompositionStart={handleCompositionStart} onCompositionEnd={handleCompositionEnd}
        autoComplete="off" maxLength={180} spellCheck={false} />
      <button type="button" className={styles.clear} data-testid="ps-clear" data-act="clear" aria-label={t('search.clear')}
        hidden={draft.length === 0} onClick={() => resetToEntry(true)}><CloseIcon /></button>
      <button type="submit" className={styles.submit} data-testid="ps-submit" aria-busy={pending ? 'true' : 'false'}>
        <span className={styles.spin} data-testid="ps-loading" aria-hidden="true" hidden={!pending} />
        <span>{pending ? t('search.loading') : t('search.submit')}</span>
      </button>
      <span className={styles.status} data-testid="ps-live" role="status" aria-live="polite" aria-atomic="true">{pending ? t('search.loading') : ''}</span>
    </form>
    <div className={styles.body} aria-busy={pending ? 'true' : undefined}>{body}</div>
  </div>;
}
