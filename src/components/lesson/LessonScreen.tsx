'use client';

import { useEffect, useState } from 'react';
import type { LessonView, LessonOpen, ManageFrame } from '@/lib/view/types';
import { LessonHeader } from './LessonHeader';
import { Toc } from './Toc';
import { Summary } from './Summary';
import { MasteryRow } from './MasteryRow';
import { LessonCard } from './LessonCard';
import { CheatTable } from './CheatTable';
import styles from './LessonScreen.module.css';

type FocusTarget = { kind: 'card'; id: string } | { kind: 'section'; id: string } | { kind: 'page' };

export function LessonScreen({ view, initialOpen, initialManage }: {
  view: LessonView;
  initialOpen?: LessonOpen;
  initialManage?: ManageFrame;
}) {
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [pendingFocus, setPendingFocus] = useState<FocusTarget | null>(null);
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