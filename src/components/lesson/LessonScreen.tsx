'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useRouter } from 'next/navigation';
import { isValidSearchToken, readReturnContext, setActiveReturnToken } from '@/components/search/returnContext';
import { literalTokens } from '@/lib/search/match';
import { t } from '@/copy/zh-CN';
import type { LessonView, LessonOpen, ManageFrame, LessonSearchLocationView } from '@/lib/view/types';
import { LessonHeader } from './LessonHeader';
import { Toc } from './Toc';
import { Summary } from './Summary';
import { MasteryRow } from './MasteryRow';
import { LessonCard } from './LessonCard';
import { CheatTable } from './CheatTable';
import styles from './LessonScreen.module.css';

type FocusTarget = { kind: 'card'; id: string } | { kind: 'section'; id: string } | { kind: 'page' };

export interface LessonSearchCandidate {
  cardId: string;
  token: string;
  eligible: boolean;
}

export function LessonScreen({ view, initialOpen, initialManage, searchCandidate, resolvedSearch }: {
  view: LessonView;
  initialOpen?: LessonOpen;
  initialManage?: ManageFrame;
  searchCandidate?: LessonSearchCandidate;
  resolvedSearch?: LessonSearchLocationView;
}) {
  const router = useRouter();
  const layoutRef = useRef<HTMLDivElement>(null);
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [pendingFocus, setPendingFocus] = useState<FocusTarget | null>(null);
  const [candidateSearch, setCandidateSearch] = useState<LessonSearchLocationView | null>(null);
  const [candidateReady, setCandidateReady] = useState(() => searchCandidate === undefined);
  const [staleRedirect, setStaleRedirect] = useState(false);
  const activeSearch = resolvedSearch !== undefined ? resolvedSearch : candidateSearch;
  const ready = resolvedSearch !== undefined || candidateReady;
  const sections = view.sections
    .map((section) => ({ ...section, cards: section.cards.filter((card) => !removed.has(card.id)) }))
    .filter((section) => section.cards.length > 0);

  useEffect(() => {
    if (!pendingFocus) return;
    const frame = requestAnimationFrame(() => {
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
      const card = layoutRef.current?.querySelector<HTMLElement>('[data-search-target="true"]');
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

  const manageCardId = initialManage && (initialManage.kind === 'card-menu' || initialManage.kind === 'card-delete')
    ? initialManage.cardId
    : undefined;
  const manageKind = initialManage?.kind === 'card-menu' ? 'menu' : initialManage?.kind === 'card-delete' ? 'delete' : undefined;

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
      <div className={styles.searchLayout} key={view.sourceId} ref={layoutRef}>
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
            <h2 data-testid="ls-sec-title" tabIndex={-1}>{section.title}</h2>
            {section.cards.map(card => <LessonCard key={card.id} card={card} view={view}
              initialOpen={card.id === initialOpen?.cardId ? initialOpen : undefined}
              initialManage={card.id === manageCardId ? manageKind : undefined}
              onDeleted={onDeleted} />)}
          </section>)}
        </>}
      </div>
    </div>
  </>;
}
