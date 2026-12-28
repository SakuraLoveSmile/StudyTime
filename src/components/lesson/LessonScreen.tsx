'use client';

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { isValidSearchToken, readReturnContext, setActiveReturnToken } from '@/components/search/returnContext';
import { literalTokens } from '@/lib/search/match';
import { t } from '@/copy/zh-CN';
import type { LessonView, LessonOpen, ManageFrame, LessonSearchLocationView, LessonWriteInitial, DraftEditValues } from '@/lib/view/types';
import { usePreviewSlot, type PreviewLayout } from '@/components/shell/LessonPreviewSlot';
import { LessonHeader } from './LessonHeader';
import { Toc } from './Toc';
import { Summary } from './Summary';
import { MasteryRow } from './MasteryRow';
import { LessonCard } from './LessonCard';
import { TextButton } from '@/components/ui/TextButton';
import { DraftEditDialog } from '@/components/import/DraftEditDialog';
import { createOwnCard } from '@/app/actions/cards';
import { SaveRefused } from '@/lib/derive/draft-edit';
import { uuidV4 } from '@/lib/format/uuid';
import { CheatTable } from './CheatTable';
import { PdfPreview, type PreviewRequest } from './PdfPreview';
import styles from './LessonScreen.module.css';

type FocusTarget = { kind: 'card'; id: string } | { kind: 'section'; id: string } | { kind: 'page' };

export interface LessonSearchCandidate {
  cardId: string;
  token: string;
  eligible: boolean;
}

interface PreviewSession {
  id: number;
  request: PreviewRequest;
  trigger: HTMLElement | null;
  triggerCardId: string;
}

interface CourseAnchor {
  cardId: string;
  offset: number;
  docScroll: number;
}

interface ClosingInfo {
  trigger: HTMLElement | null;
  triggerCardId: string;
}

function findCard(cardId: string): HTMLElement | null {
  const cards = document.querySelectorAll<HTMLElement>('[data-testid="ls-card"]');
  for (const card of cards) if (card.dataset.card === cardId) return card;
  return null;
}

const EMPTY_WRITE: DraftEditValues = { q: '', one: '', ptsText: '', deep: '', quote: '' };

export function LessonScreen({ view, initialOpen, initialManage, searchCandidate, resolvedSearch, initialWrite }: {
  view: LessonView;
  initialOpen?: LessonOpen;
  initialManage?: ManageFrame;
  searchCandidate?: LessonSearchCandidate;
  resolvedSearch?: LessonSearchLocationView;
  initialWrite?: LessonWriteInitial;
}) {
  const router = useRouter();
  const searchLayoutRef = useRef<HTMLDivElement>(null);
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [pendingFocus, setPendingFocus] = useState<FocusTarget | null>(null);
  const [candidateSearch, setCandidateSearch] = useState<LessonSearchLocationView | null>(null);
  const [candidateReady, setCandidateReady] = useState(() => searchCandidate === undefined);
  const [staleRedirect, setStaleRedirect] = useState(false);
  const activeSearch = resolvedSearch !== undefined ? resolvedSearch : candidateSearch;
  const ready = resolvedSearch !== undefined || candidateReady;
  const [session, setSession] = useState<PreviewSession | null>(null);
  const [kept, setKept] = useState<{ id: string | null; values?: DraftEditValues }>(
    () => ({ id: initialWrite?.values ? uuidV4() : null, values: initialWrite?.values }));
  const [writeDialog, setWriteDialog] = useState<{ section: { id: string; title: string }; start: DraftEditValues; error?: string } | null>(
    () => initialWrite ? {
      section: initialWrite.section,
      start: initialWrite.values ?? { ...EMPTY_WRITE },
      error: initialWrite.failed === 'section' ? t('card.write.sectionGone')
        : initialWrite.failed === 'request' ? t('import.drafts.edit.saveFailed') : undefined,
    } : null);
  const [pendingNewCard, setPendingNewCard] = useState<string | null>(null);
  const [layout, setLayout] = useState<PreviewLayout>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'side';
    return window.matchMedia('(max-width: 1099px)').matches ? 'full' : 'side';
  });
  const slot = usePreviewSlot();
  const slotRef = useRef(slot);
  const layoutRef = useRef(layout);
  const sessionRef = useRef<PreviewSession | null>(null);
  const sessionIdRef = useRef(0);
  const anchorRef = useRef<CourseAnchor | null>(null);
  const preFullAnchorRef = useRef<{ cardId: string; offset: number } | null>(null);
  const closingRef = useRef<ClosingInfo | null>(null);
  const prevOpenRef = useRef(false);
  const prevLayoutRef = useRef<PreviewLayout>(layout);
  const docLockRef = useRef<{ html: string; body: string } | null>(null);
  const inertRef = useRef<{ main: HTMLElement | null; side: HTMLElement | null } | null>(null);

  useLayoutEffect(() => {
    slotRef.current = slot;
    layoutRef.current = layout;
  }, [slot, layout]);

  const sections = view.sections
    .map((section) => ({ ...section, cards: section.cards.filter((card) => !removed.has(card.id)) }))
    .filter((section) => section.cards.length > 0);

  useEffect(() => {
    if (!pendingNewCard) return;
    const id = pendingNewCard;
    const exists = view.sections.some((section) => section.cards.some((card) => card.id === id));
    if (!exists) return;
    queueMicrotask(() => {
      if (!document.querySelector('[role="dialog"], [role="menu"]')) setPendingFocus({ kind: 'card', id });
      setPendingNewCard(null);
    });
  }, [view, pendingNewCard]);

  useEffect(() => {
    if (!pendingFocus) return;
    const frame = requestAnimationFrame(() => {
      if (document.querySelector('[role="dialog"], [role="menu"]')) {
        setPendingFocus(null);
        return;
      }
      const selector = pendingFocus.kind === 'card'
        ? `[data-testid="ls-card"][data-card="${CSS.escape(pendingFocus.id)}"] [data-testid="ls-card-head"]`
        : pendingFocus.kind === 'section'
          ? `[data-section="${CSS.escape(pendingFocus.id)}"] [data-testid="ls-sec-title"]`
          : '[data-testid="ls-title"]';
      document.querySelector<HTMLElement>(selector)?.focus();
      setPendingFocus(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [pendingFocus, removed]);

  useEffect(() => {
    if (resolvedSearch !== undefined || !searchCandidate) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (!isValidSearchToken(searchCandidate.token)) {
        setCandidateSearch(null);
        setCandidateReady(true);
        return;
      }
      const context = readReturnContext(searchCandidate.token);
      if (!context || context.targetSourceId !== view.sourceId || context.targetCardId !== searchCandidate.cardId) {
        setCandidateSearch(null);
        setCandidateReady(true);
        return;
      }
      const present = view.sections.some(section => section.cards.some(card => card.id === searchCandidate.cardId));
      if (!searchCandidate.eligible || !present) {
        setCandidateSearch(null);
        setStaleRedirect(true);
        setActiveReturnToken(searchCandidate.token);
        router.replace('/library');
        return;
      }
      setCandidateSearch({
        cardId: searchCandidate.cardId,
        token: searchCandidate.token,
        query: context.query,
        answerTab: context.answerTab,
      });
      setCandidateReady(true);
    });
    return () => { cancelled = true; };
  }, [resolvedSearch, searchCandidate, view.sourceId, view.sections, router]);

  useEffect(() => {
    if (!activeSearch || !ready) return;
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      if (cancelled) return;
      const card = searchLayoutRef.current?.querySelector<HTMLElement>('[data-search-target="true"]');
      const head = card?.querySelector<HTMLElement>('[data-testid="ls-card-head"]');
      const marker = card?.querySelector<HTMLElement>('[data-testid="ps-target-badge"]');
      head?.focus({ preventScroll: true });
      marker?.scrollIntoView?.({ block: 'nearest' });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [activeSearch, ready, view.sourceId]);

  function handleBack(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    if (!activeSearch) return;
    setActiveReturnToken(activeSearch.token);
    if (typeof window !== 'undefined' && window.history.length > 1) router.back();
    else router.replace('/library');
  }

  function focusAfterDelete(cardId: string) {
    const current = sections.find((section) => section.cards.some((card) => card.id === cardId));
    if (!current) {
      setPendingFocus({ kind: 'page' });
      return;
    }
    const index = current.cards.findIndex((card) => card.id === cardId);
    const nextCard = current.cards.slice(index + 1).find((card) => !removed.has(card.id));
    if (nextCard) {
      setPendingFocus({ kind: 'card', id: nextCard.id });
      return;
    }
    const currentIndex = sections.findIndex((section) => section.id === current.id);
    const nextSection = sections.slice(currentIndex + 1).find((section) => section.cards.length > 0);
    setPendingFocus(nextSection ? { kind: 'section', id: nextSection.id } : { kind: 'page' });
  }

  function onDeleted(cardId: string) {
    focusAfterDelete(cardId);
    setRemoved((previous) => new Set(previous).add(cardId));
  }

  function register(open: boolean, nextLayout: PreviewLayout) {
    if (view.kind !== 'pdf') return;
    slotRef.current?.register({ owner: view.sourceId, layout: nextLayout, open });
  }

  function captureTopmostCourseAnchor() {
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]');
    if (!main) return;
    const mainRect = main.getBoundingClientRect();
    let best: { cardId: string; offset: number; top: number } | null = null;
    for (const card of Array.from(main.querySelectorAll<HTMLElement>('[data-testid="ls-card"]'))) {
      const rect = card.getBoundingClientRect();
      if (rect.bottom <= mainRect.top || rect.top >= mainRect.bottom) continue;
      if (!best || rect.top < best.top) {
        best = { cardId: card.dataset.card ?? '', offset: rect.top - mainRect.top, top: rect.top };
      }
    }
    if (best) preFullAnchorRef.current = { cardId: best.cardId, offset: best.offset };
  }

  function openPreview(request: PreviewRequest, trigger: HTMLElement) {
    const open = sessionRef.current !== null;
    const cardEl = trigger.closest<HTMLElement>('[data-testid="ls-card"]') ?? findCard(request.cardId);
    const cardId = cardEl?.dataset.card ?? request.cardId;
    if (!open) {
      const offset = cardEl ? cardEl.getBoundingClientRect().top : 0;
      anchorRef.current = { cardId, offset, docScroll: window.scrollY };
      preFullAnchorRef.current = { cardId, offset };
    }
    const next: PreviewSession = { id: ++sessionIdRef.current, request, trigger, triggerCardId: cardId };
    sessionRef.current = next;
    setSession(next);
    register(true, layoutRef.current);
  }

  function closePreview() {
    const current = sessionRef.current;
    if (!current) return;
    closingRef.current = { trigger: current.trigger, triggerCardId: current.triggerCardId };
    sessionRef.current = null;
    setSession(null);
    register(false, layoutRef.current);
  }

  function lockDocument() {
    if (docLockRef.current) return;
    const root = document.documentElement;
    const body = document.body;
    const scrollY = window.scrollY;
    docLockRef.current = { html: root.style.overflow, body: body.style.overflow };
    root.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    if (window.scrollY !== scrollY) window.scrollTo(0, scrollY);
  }

  function unlockDocument() {
    const saved = docLockRef.current;
    if (!saved) return;
    docLockRef.current = null;
    document.documentElement.style.overflow = saved.html;
    document.body.style.overflow = saved.body;
  }

  function setBackgroundInert(on: boolean) {
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]');
    const side = document.querySelector<HTMLElement>('[data-testid="sh-side"]');
    if (on) {
      if (inertRef.current) return;
      inertRef.current = { main, side };
      main?.setAttribute('inert', '');
      main?.setAttribute('aria-hidden', 'true');
      side?.setAttribute('inert', '');
      side?.setAttribute('aria-hidden', 'true');
    } else {
      const stored = inertRef.current;
      inertRef.current = null;
      for (const element of [stored?.main ?? null, stored?.side ?? null, main, side]) {
        if (!element) continue;
        element.removeAttribute('inert');
        element.removeAttribute('aria-hidden');
      }
    }
  }

  function focusPanelTitle(panel: HTMLElement | null) {
    const target = (panel ?? document.querySelector<HTMLElement>('[data-testid="pd-panel"]'))
      ?.querySelector<HTMLElement>('[data-testid="pd-title"]');
    target?.focus({ preventScroll: true });
  }

  function correctMainScroll(anchor: { cardId: string; offset: number } | null) {
    const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]');
    if (!main || !anchor) return;
    const card = findCard(anchor.cardId);
    if (!card) return;
    const max = Math.max(0, main.scrollHeight - main.clientHeight);
    const mainRect = main.getBoundingClientRect();
    const target = main.scrollTop + card.getBoundingClientRect().top - mainRect.top - anchor.offset;
    main.scrollTop = Math.max(0, Math.min(max, target));
  }

  function restoreDocumentScroll(anchor: CourseAnchor | null) {
    if (!anchor) return;
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const card = findCard(anchor.cardId);
    if (card) {
      const target = window.scrollY + card.getBoundingClientRect().top - 0 - anchor.offset;
      window.scrollTo(0, Math.max(0, Math.min(max, target)));
    } else {
      window.scrollTo(0, Math.max(0, Math.min(max, anchor.docScroll)));
    }
  }

  function restoreFocusOnClose(closing: ClosingInfo | null, anchor: CourseAnchor | null) {
    const trigger = closing?.trigger ?? null;
    if (trigger && trigger.isConnected) {
      trigger.focus({ preventScroll: true });
      return;
    }
    const cardId = closing?.triggerCardId ?? anchor?.cardId;
    const card = cardId ? findCard(cardId) : null;
    const toggle = card?.querySelector<HTMLElement>('[data-testid="ls-srcbtn"]');
    if (toggle?.isConnected) {
      toggle.focus({ preventScroll: true });
      return;
    }
    const heading = document.querySelector<HTMLElement>('[data-testid="ls-title"]');
    if (heading?.isConnected) heading.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (view.kind !== 'pdf') return;
    register(false, layoutRef.current);
    return () => {
      setBackgroundInert(false);
      unlockDocument();
      anchorRef.current = null;
      preFullAnchorRef.current = null;
      closingRef.current = null;
      slotRef.current?.unregister(view.sourceId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.kind, view.sourceId]);

  useEffect(() => {
    if (view.kind !== 'pdf' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(max-width: 1099px)');
    const update = () => {
      const next: PreviewLayout = query.matches ? 'full' : 'side';
      if (layoutRef.current === next) return;
      const previous = layoutRef.current;
      if (sessionRef.current && previous === 'side' && next === 'full') captureTopmostCourseAnchor();
      layoutRef.current = next;
      setLayout(next);
      register(sessionRef.current !== null, next);
    };
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.kind, view.sourceId]);

  const host = slot?.host ?? null;
  const open = session !== null;

  useLayoutEffect(() => {
    if (view.kind !== 'pdf') return;
    const previousOpen = prevOpenRef.current;
    const previousLayout = prevLayoutRef.current;
    const panel = document.querySelector<HTMLElement>('[data-testid="pd-panel"]');

    if (!previousOpen && open) {
      if (layout === 'full') {
        if (!panel) return;
        lockDocument();
        const active = document.activeElement as HTMLElement | null;
        if (!active || !panel.contains(active)) focusPanelTitle(panel);
        setBackgroundInert(true);
      } else {
        correctMainScroll(anchorRef.current);
      }
    } else if (previousOpen && !open) {
      setBackgroundInert(false);
      unlockDocument();
      const anchor = anchorRef.current;
      const closing = closingRef.current;
      restoreDocumentScroll(anchor);
      restoreFocusOnClose(closing, anchor);
      anchorRef.current = null;
      preFullAnchorRef.current = null;
      closingRef.current = null;
      correctMainScroll(null);
    } else if (open && previousOpen && previousLayout !== layout) {
      if (layout === 'full') {
        if (!panel) return;
        const anchor = preFullAnchorRef.current ?? anchorRef.current;
        if (anchor) {
          const card = findCard(anchor.cardId);
          if (card) {
            const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
            const target = window.scrollY + card.getBoundingClientRect().top - 0 - anchor.offset;
            window.scrollTo(0, Math.max(0, Math.min(max, target)));
          }
        }
        const active = document.activeElement as HTMLElement | null;
        if (!active || !panel.contains(active)) focusPanelTitle(panel);
        lockDocument();
        setBackgroundInert(true);
      } else {
        setBackgroundInert(false);
        unlockDocument();
        correctMainScroll(preFullAnchorRef.current ?? anchorRef.current);
        const active = document.activeElement as HTMLElement | null;
        if (!active || active === document.body || !panel?.contains(active)) focusPanelTitle(panel);
      }
    } else if (open && previousOpen && layout === 'full') {
      if (panel) {
        if (!docLockRef.current) lockDocument();
        if (!inertRef.current) {
          const active = document.activeElement as HTMLElement | null;
          if (!active || !panel.contains(active)) focusPanelTitle(panel);
          setBackgroundInert(true);
        }
      }
    }
    prevOpenRef.current = open;
    prevLayoutRef.current = layout;
  }, [view.kind, view.sourceId, open, layout, host]);

  const manageCardId = initialManage && (initialManage.kind === 'card-menu' || initialManage.kind === 'card-delete')
    ? initialManage.cardId
    : undefined;
  const manageKind = initialManage?.kind === 'card-menu' ? 'menu' : initialManage?.kind === 'card-delete' ? 'delete' : undefined;

  function openWrite(section: { id: string; title: string }) {
    const id = kept.id ?? uuidV4();
    if (!kept.id) setKept({ ...kept, id });
    setWriteDialog({ section, start: kept.values ?? { ...EMPTY_WRITE } });
  }

  if (staleRedirect) return null;
  if (!ready) return null;

  const highlightTokens = activeSearch ? literalTokens(activeSearch.query) : undefined;
  const orderedCards = sections.flatMap(section => section.cards);
  const locatedIndex = activeSearch ? orderedCards.findIndex(card => card.id === activeSearch.cardId) + 1 : 0;
  const targetSection = activeSearch
    ? sections.find(section => section.cards.some(card => card.id === activeSearch.cardId))
    : undefined;

  if (activeSearch) {
    const tokens = highlightTokens ?? [];
    return <div className={styles.searchLesson}>
      <LessonHeader view={view} highlightTokens={highlightTokens} onBack={handleBack} searchMode />
      <div className={styles.searchLayout} key={view.sourceId} ref={searchLayoutRef}>
        <Toc sections={sections} search activeSectionId={targetSection?.id} />
        <div className={styles.searchBody}>
          {sections.map(section => {
            const containsTarget = section.cards.some(card => card.id === activeSearch.cardId);
            return <section key={section.id} id={section.id} data-section={section.id} data-testid="ls-sec" className={styles.searchSection}>
              <div className={styles.searchSectionHead}>
                <h2 data-testid="ls-sec-title" tabIndex={-1}>{section.title}</h2>
                {containsTarget && <span className={styles.located} data-testid="ps-located">{t('search.lesson.position', { index: locatedIndex })}</span>}
              </div>
              {section.cards.map(card => {
                const isTarget = card.id === activeSearch.cardId;
                return <LessonCard key={`${activeSearch.token}:${activeSearch.cardId}:${card.id}`} card={card} view={view}
                  initialOpen={isTarget ? { cardId: card.id, tab: activeSearch.answerTab, source: false } : undefined}
                  search={{ answerTab: activeSearch.answerTab, tokens, target: isTarget }} />;
              })}
            </section>;
          })}
        </div>
      </div>
    </div>;
  }

  return <>
    <LessonHeader view={view} />
    <div className={styles.layout} key={view.sourceId}>
      <Toc sections={sections} />
      <div className={styles.body}>
        {view.view === 'cheat' ? <CheatTable sections={sections} /> : <>
          <Summary items={view.summary} />
          <MasteryRow mastery={view.mastery} />
          {sections.map(section => <section key={section.id} id={section.id} data-section={section.id} data-testid="ls-sec" className={styles.section}>
            <div className={styles.secHead} data-testid="fx-sec-head">
              <h2 id={`sec-title-${section.id}`} data-testid="ls-sec-title" tabIndex={-1}>{section.title}</h2>
              <TextButton data-testid="fx-write" aria-describedby={`sec-title-${section.id}`} hit="write"
                onClick={() => openWrite({ id: section.id, title: section.title })}>{t('lesson.write')}</TextButton>
            </div>
            {section.cards.map(card => <LessonCard key={card.id} card={card} view={view}
              initialOpen={card.id === initialOpen?.cardId ? initialOpen
                : card.id === pendingNewCard ? { cardId: card.id, tab: 'one', source: false } : undefined}
              initialManage={card.id === manageCardId ? manageKind : undefined}
              onDeleted={onDeleted} onPreview={openPreview} />)}
          </section>)}
        </>}
      </div>
    </div>
    {session && host ? createPortal(
      <PdfPreview key={session.id} request={session.request} layout={layout} onRequestClose={closePreview} />,
      host,
    ) : null}
    {writeDialog && <DraftEditDialog
      start={writeDialog.start}
      mode="write"
      needsQuote={false}
      where={{ source: view.title, section: writeDialog.section.title }}
      initialError={writeDialog.error}
      onChange={(values) => setKept((current) => ({ ...current, values }))}
      onSave={async (values) => {
        const id = kept.id ?? uuidV4();
        const result = await createOwnCard({
          id, sourceId: view.sourceId, sectionId: writeDialog.section.id, values,
        });
        if (!result.ok) {
          if (result.gone === 'section') {
            router.refresh();
            throw new SaveRefused(t('card.write.sectionGone'));
          }
          if (result.gone === 'source') throw new SaveRefused(t('card.write.sourceGone'));
          throw new Error('save failed');
        }
        return id;
      }}
      onSaved={(id) => { setKept({ id: null }); setPendingNewCard(id); router.refresh(); }}
      onClose={() => setWriteDialog(null)} />}
  </>;
}
