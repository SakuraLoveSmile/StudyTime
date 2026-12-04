'use client';

import type { LessonView, LessonOpen } from '@/lib/view/types';
import { LessonHeader } from './LessonHeader';
import { Toc } from './Toc';
import { Summary } from './Summary';
import { MasteryRow } from './MasteryRow';
import { LessonCard } from './LessonCard';
import { CheatTable } from './CheatTable';
import styles from './LessonScreen.module.css';

export function LessonScreen({ view, initialOpen }: { view: LessonView; initialOpen?: LessonOpen }) {
  const sections = view.sections.filter(section => section.cards.length > 0);
  return <>
    <LessonHeader view={view} />
    <div className={styles.layout} key={view.sourceId}>
      <Toc sections={sections} />
      <div className={styles.body}>
        {view.view === 'cheat' ? <CheatTable sections={sections} /> : <>
          <Summary items={view.summary} />
          <MasteryRow mastery={view.mastery} />
          {sections.map(section => <section key={section.id} id={section.id} data-section={section.id} data-testid="ls-sec" className={styles.section}>
            <h2 data-testid="ls-sec-title">{section.title}</h2>
            {section.cards.map(card => <LessonCard key={card.id} card={card} view={view}
              initialOpen={card.id === initialOpen?.cardId ? initialOpen : undefined} />)}
          </section>)}
        </>}
      </div>
    </div>
  </>;
}
