'use client';

import { useId } from 'react';
import { AnswerBlock } from '@/components/answer/AnswerBlock';
import { Button } from '@/components/ui/Button';
import { KeyCap } from '@/components/ui/KeyCap';
import { t } from '@/copy/zh-CN';
import { reviewSource, type Rating } from '@/lib/derive/review';
import type { FollowupChipView, FollowupActionResult } from '@/lib/followup/types';
import type { ReviewView } from '@/lib/view/types';
import { DoneCard } from './DoneCard';
import { useReviewDoneBadge } from '@/app/(app)/AppShell';
import { EmptyCard } from './EmptyCard';
import { Progress } from './Progress';
import { Ratings } from './Ratings';
import styles from './ReviewScreen.module.css';

interface Props {
  view: ReviewView;
  onType?(text: string): void;
  onReveal?(): void;
  onRate?(rating: Rating): void;
  onGenerateFollowup?(sourceId: string, cardId: string, question: string): Promise<FollowupActionResult>;
  onFollowupStateChange?(cardId: string, index: number, chip: FollowupChipView): void;
}

export function ReviewScreen({ view, onType, onReveal, onRate, onGenerateFollowup, onFollowupStateChange }: Props) {
  useReviewDoneBadge(view.phase === 'done');
  const inputId = useId();
  const { phase, card, typed = '', index, total, intervals } = view;
  const revealed = phase === 'answer';
  return <div className={styles.column}>
    {phase === 'done' && view.done && <DoneCard done={view.done} />}
    {phase === 'empty' && <EmptyCard nextDue={view.nextDue ?? 0} />}
    {(phase === 'question' || revealed) && card && index !== undefined && total !== undefined && <>
      <Progress card={card} index={index} total={total} />
      <section className={styles.card} data-testid="rv-card" data-revealed={revealed}>
        <h2 className={styles.question} data-testid="rv-q">{card.q}</h2>
        {revealed ? <>
          {typed.trim() && <div className={styles.mine} data-testid="rv-mine">
            <span className={styles.small} data-testid="rv-mine-label">{t('review.mine')}</span>
            <span className={styles.echo} data-testid="rv-mine-text">{typed}</span>
          </div>}
          <AnswerBlock key={card.id} card={card} sourceId={card.sourceId}
            onGenerate={onGenerateFollowup} onStateChange={onFollowupStateChange} />
          <span className={styles.small} data-testid="rv-src">{reviewSource(card)}</span>
        </> : <>
          <label className={styles.small} htmlFor={inputId} data-testid="rv-input-label">{t('review.input.label')}</label>
          <textarea className={styles.input} id={inputId} data-testid="rv-input" value={typed}
            readOnly={!onType} onChange={event => onType?.(event.target.value)} />
          <div><Button onClick={onReveal} data-testid="rv-reveal">{t('review.reveal')}
            <KeyCap className={styles.keycap} data-testid="rv-reveal-kbd">{t('review.reveal.key')}</KeyCap>
          </Button></div>
        </>}
      </section>
      {revealed && intervals && <Ratings intervals={intervals} onRate={onRate} />}
      <p className={`${styles.small} ${styles.keys}`} data-testid="rv-keys">{t('review.keys')}</p>
    </>}
  </div>;
}
