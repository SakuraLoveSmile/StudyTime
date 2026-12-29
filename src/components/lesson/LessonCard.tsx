'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnswerBlock } from '@/components/answer/AnswerBlock';
import { CardManage } from '@/components/manage/CardManage';
import { DeepText } from '@/components/search/DeepText';
import { HighlightedText } from '@/components/search/HighlightedText';
import { t } from '@/copy/zh-CN';
import { difficultyDots, masteryText, pdfLocation, sourceButtonText } from '@/lib/derive/lesson';
import type { CardView, LessonOpen, LessonView } from '@/lib/view/types';
import type { PreviewRequest } from './PdfPreview';
import { SourceQuote } from './SourceQuote';
import mastery from './MasteryRow.module.css';
import styles from './LessonCard.module.css';

function TargetBadgeIcon() {
  return <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"><circle cx="8" cy="8" r="4.4" /><circle cx="8" cy="8" r="1.5" /><path d="M8 1v2m0 10v2M1 8h2m10 0h2" /></svg>;
}

interface SearchCardMode {
  answerTab: LessonOpen['tab'];
  tokens: readonly string[];
  target: boolean;
}

export function LessonCard({ card, view, initialOpen, initialManage, search, onDeleted, onPreview }: {
  card: CardView;
  view: LessonView;
  initialOpen?: LessonOpen;
  initialManage?: 'menu' | 'delete';
  search?: SearchCardMode;
  onDeleted?: (cardId: string) => void;
  onPreview?: (request: PreviewRequest, trigger: HTMLElement) => void;
}) {
  // Mount the answer on first open, then keep its tab state through collapses.
  const [state, setState] = useState<'unopened' | 'open' | 'closed'>(initialOpen ? 'open' : 'unopened');
  const [sourceOpen, setSourceOpen] = useState(initialOpen?.source ?? false);
  // A card already mounted (e.g. refreshed in place while its write was kept) still opens
  // when its open request arrives later (§5.13.3, B-FX-44).
  const initialOpenRef = useRef(initialOpen);
  useEffect(() => {
    const previous = initialOpenRef.current;
    initialOpenRef.current = initialOpen;
    if (initialOpen && !previous) {
      setState('open');
      setSourceOpen(initialOpen.source ?? false);
    }
  }, [initialOpen]);
  const [localPaused, setLocalPaused] = useState<{ card: CardView; value: boolean }>({ card, value: card.paused });
  const paused = localPaused.card === card ? localPaused.value : card.paused;
  const cardMarked = card.marked === true;
  const [localMarked, setLocalMarked] = useState<{ card: CardView; value: boolean }>({ card, value: cardMarked });
  const rawMarked = localMarked.card === card ? localMarked.value : cardMarked;
  const marked = rawMarked && !paused;
  const router = useRouter();
  const open = state === 'open';
  const isSearch = search !== undefined;
  const isTarget = isSearch && search.target;
  const highlightTokens = isTarget ? search.tokens : undefined;
  const searchAnswer = isSearch
    ? search.answerTab === 'pts'
      ? <ol>{card.pts.map((point, index) => <li key={index}><HighlightedText text={point} tokens={highlightTokens} /></li>)}</ol>
      : search.answerTab === 'deep'
        ? <p><DeepText text={card.deep} tokens={highlightTokens} /></p>
        : <p><HighlightedText text={card.one} tokens={highlightTokens} /></p>
    : null;
  return <div className={`${styles.card} ${isTarget ? styles.target : ''}`} data-testid="ls-card" data-card={card.id} data-open={open}
    data-paused={paused ? 'true' : undefined} data-marked={marked ? 'true' : undefined} data-search-target={isTarget ? 'true' : undefined}>
    {isTarget && <div className={styles.matchNote} data-testid="ps-target-badge"><TargetBadgeIcon /><span>{t('search.lesson.located')}</span></div>}
    <button type="button" className={`${styles.head} ${isSearch ? styles.searchCardHead : ''}`} aria-expanded={open} data-testid="ls-card-head" data-act="expand"
      onClick={() => setState(open ? 'closed' : 'open')}>
      <span className={styles.question} data-testid="ls-card-q"><HighlightedText text={card.q} tokens={highlightTokens} /></span>
      {isSearch
        ? <span className={styles.searchToggle}>{t(open ? 'search.lesson.collapse' : 'search.lesson.expand')}</span>
        : <span className={styles.side}>
          {paused
            ? <span className={styles.paused} data-testid="mg-card-paused">{t('card.paused')}</span>
            : marked && <span className={styles.paused} data-testid="fx-card-marked">{t('card.marked')}</span>}
          {card.own
            ? <span className={styles.own} data-testid="fx-own">{t('card.own')}</span>
            : <span className={styles.dots} data-testid="ls-card-diff" data-value={card.difficulty}>{difficultyDots(card.difficulty)}</span>}
          <span className={mastery.chip} data-testid="ls-card-mast" data-level={card.level}>{masteryText(card.level)}</span>
        </span>}
    </button>
    {isSearch
      ? <div className={styles.searchBodyPane} hidden={!open} data-testid="ls-card-body">{searchAnswer}</div>
      : state !== 'unopened' && <div className={styles.body} hidden={!open} data-testid="ls-card-body">
        <AnswerBlock card={card} sourceId={view.sourceId} initialTab={initialOpen?.tab} highlightTokens={highlightTokens} />
        <div className={styles.actions}>
          {!card.own && <button type="button" className={styles.source} aria-expanded={sourceOpen} data-testid="ls-srcbtn"
            data-open={sourceOpen} onClick={() => setSourceOpen(!sourceOpen)}>{sourceButtonText(card, sourceOpen, view.kind === 'pdf' && pdfLocation(card).kind !== 'known')}</button>}
          {card.status === 'adopted' && <CardManage card={marked ? card : { ...card, marked: undefined }}
            sourceId={view.sourceId} paused={paused}
            initial={initialManage}
            onPaused={(next) => {
              setLocalPaused({ card, value: next });
              if (next) setLocalMarked({ card, value: false });
              router.refresh();
            }}
            onMarked={(next) => { setLocalMarked({ card, value: next }); }}
            onDeleted={(cardId) => { onDeleted?.(cardId); router.refresh(); }} />}
        </div>
        {sourceOpen && !card.own && <SourceQuote card={card} view={view} onPreview={onPreview} />}
      </div>}
  </div>;
}
