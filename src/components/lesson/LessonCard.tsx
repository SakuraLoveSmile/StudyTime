import { useState } from 'react';
import { AnswerBlock } from '@/components/answer/AnswerBlock';
import { difficultyDots, masteryText, sourceButtonText } from '@/lib/derive/lesson';
import type { CardView, LessonOpen, LessonView } from '@/lib/view/types';
import { SourceQuote } from './SourceQuote';
import mastery from './MasteryRow.module.css';
import styles from './LessonCard.module.css';

export function LessonCard({ card, view, initialOpen }: { card: CardView; view: LessonView; initialOpen?: LessonOpen }) {
  // Mount the answer on first open, then keep its tab state through collapses.
  const [state, setState] = useState<'unopened' | 'open' | 'closed'>(initialOpen ? 'open' : 'unopened');
  const [sourceOpen, setSourceOpen] = useState(initialOpen?.source ?? false);
  const open = state === 'open';
  return <div className={styles.card} data-testid="ls-card" data-card={card.id} data-open={open}>
    <button type="button" className={styles.head} aria-expanded={open} data-testid="ls-card-head"
      onClick={() => setState(open ? 'closed' : 'open')}>
      <span className={styles.question} data-testid="ls-card-q">{card.q}</span>
      <span className={styles.side}>
        <span className={styles.dots} data-testid="ls-card-diff" data-value={card.difficulty}>{difficultyDots(card.difficulty)}</span>
        <span className={mastery.chip} data-testid="ls-card-mast" data-level={card.level}>{masteryText(card.level)}</span>
      </span>
    </button>
    {state !== 'unopened' && <div className={styles.body} hidden={!open} data-testid="ls-card-body">
      <AnswerBlock card={card} sourceId={view.sourceId} initialTab={initialOpen?.tab} />
      <button type="button" className={styles.source} aria-expanded={sourceOpen} data-testid="ls-srcbtn"
        data-open={sourceOpen} onClick={() => setSourceOpen(!sourceOpen)}>{sourceButtonText(card, sourceOpen)}</button>
      {sourceOpen && <SourceQuote card={card} view={view} />}
    </div>}
  </div>;
}
