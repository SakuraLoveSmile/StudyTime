'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnswerBlock } from '@/components/answer/AnswerBlock';
import { CardManage } from '@/components/manage/CardManage';
import { t } from '@/copy/zh-CN';
import { difficultyDots, masteryText, pdfLocation, sourceButtonText } from '@/lib/derive/lesson';
import type { CardView, LessonOpen, LessonView } from '@/lib/view/types';
import type { PreviewRequest } from './PdfPreview';
import { SourceQuote } from './SourceQuote';
import mastery from './MasteryRow.module.css';
import styles from './LessonCard.module.css';

export function LessonCard({ card, view, initialOpen, initialManage, onDeleted, onPreview }: {
  card: CardView;
  view: LessonView;
  initialOpen?: LessonOpen;
  initialManage?: 'menu' | 'delete';
  onDeleted?: (cardId: string) => void;
  onPreview?: (request: PreviewRequest, trigger: HTMLElement) => void;
}) {
  // Mount the answer on first open, then keep its tab state through collapses.
  const [state, setState] = useState<'unopened' | 'open' | 'closed'>(initialOpen ? 'open' : 'unopened');
  const [sourceOpen, setSourceOpen] = useState(initialOpen?.source ?? false);
  const [paused, setPaused] = useState(card.paused);
  const router = useRouter();
  const open = state === 'open';
  return <div className={styles.card} data-testid="ls-card" data-card={card.id} data-open={open}
    data-paused={paused ? 'true' : undefined}>
    <button type="button" className={styles.head} aria-expanded={open} data-testid="ls-card-head"
      onClick={() => setState(open ? 'closed' : 'open')}>
      <span className={styles.question} data-testid="ls-card-q">{card.q}</span>
      <span className={styles.side}>
        {paused && <span className={styles.paused} data-testid="mg-card-paused">{t('card.paused')}</span>}
        <span className={styles.dots} data-testid="ls-card-diff" data-value={card.difficulty}>{difficultyDots(card.difficulty)}</span>
        <span className={mastery.chip} data-testid="ls-card-mast" data-level={card.level}>{masteryText(card.level)}</span>
      </span>
    </button>
    {state !== 'unopened' && <div className={styles.body} hidden={!open} data-testid="ls-card-body">
      <AnswerBlock card={card} sourceId={view.sourceId} initialTab={initialOpen?.tab} />
      <div className={styles.actions}>
        <button type="button" className={styles.source} aria-expanded={sourceOpen} data-testid="ls-srcbtn"
          data-open={sourceOpen} onClick={() => setSourceOpen(!sourceOpen)}>{sourceButtonText(card, sourceOpen, view.kind === 'pdf' && pdfLocation(card).kind !== 'known')}</button>
        {card.status === 'adopted' && <CardManage card={card} sourceId={view.sourceId} paused={paused}
          initial={initialManage} onPaused={(next) => { setPaused(next); router.refresh(); }}
          onDeleted={(cardId) => { onDeleted?.(cardId); router.refresh(); }} />}
      </div>
      {sourceOpen && <SourceQuote card={card} view={view} onPreview={onPreview} />}
    </div>}
  </div>;
}