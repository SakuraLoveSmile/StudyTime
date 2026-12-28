'use client';

import { useId } from 'react';
import { AnswerBlock } from '@/components/answer/AnswerBlock';
import { Button } from '@/components/ui/Button';
import { KeyCap } from '@/components/ui/KeyCap';
import { TextButton } from '@/components/ui/TextButton';
import { t } from '@/copy/zh-CN';
import { reviewSource, type Rating } from '@/lib/derive/review';
import type { FollowupChipView, FollowupActionResult } from '@/lib/followup/types';
import type { ReviewView } from '@/lib/view/types';
import { DoneCard } from './DoneCard';
import { EmptyCard } from './EmptyCard';
import { MarkedList } from './MarkedList';
import { Progress } from './Progress';
import { Ratings } from './Ratings';
import { StepLine } from './StepLine';
import { dropClick, type ChangedAt } from './half-second';
import styles from './ReviewScreen.module.css';

interface Props {
  view: ReviewView;
  onType?(text: string): void;
  onReveal?(): void;
  onRate?(rating: Rating): void;
  onMark?(): void;
  onUndo?(): void;
  onHandled?(cardId: string, due: number | null): void;
  onMore?(): void;
  onMoved?(): void;
  onSay?(text: string): void;
  changedAt?: ChangedAt;
  columnRef?: React.RefObject<HTMLDivElement | null>;
  listKey?: string;
  onGenerateFollowup?(sourceId: string, cardId: string, question: string): Promise<FollowupActionResult>;
  onFollowupStateChange?(cardId: string, index: number, chip: FollowupChipView): void;
}

export function ReviewScreen({
  view, onType, onReveal, onRate, onMark, onUndo, onHandled, onMore, onMoved, onSay,
  changedAt, columnRef, listKey, onGenerateFollowup, onFollowupStateChange,
}: Props) {
  const inputId = useId();
  const { phase, card, typed = '', index, total, intervals, step } = view;
  const revealed = phase === 'answer';
  const end = phase === 'done' || phase === 'empty';
  const left = view.left;

  function onClickCapture(event: React.MouseEvent) {
    if (!changedAt) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select')) return;
    const reveal = !!target.closest('[data-testid="rv-reveal"]');
    if (dropClick(changedAt, event.detail, reveal)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  const stepLine = step && <StepLine step={step} end={end} onUndo={onUndo ?? (() => {})} />;
  const list = <MarkedList key={listKey} place="part" cards={view.marked ?? []}
    initial={view.markedInitial} onMoved={onMoved} onSay={onSay} onHandled={onHandled} />;

  return <div className={styles.column} ref={columnRef} onClickCapture={onClickCapture}>
    {phase === 'done' && view.done && <DoneCard done={view.done} left={left}
      moreFailed={view.moreFailed === true} onMore={onMore} />}
    {phase === 'empty' && <EmptyCard nextDue={view.nextDue ?? 0} left={left}
      moreFailed={view.moreFailed === true} onMore={onMore} />}
    {end && stepLine}
    {end && list}
    {(phase === 'question' || revealed) && card && index !== undefined && total !== undefined && <>
      <Progress card={card} index={index} total={total} />
      <section className={styles.card} data-testid="rv-card" data-revealed={revealed}>
        <h2 className={styles.question} data-testid="rv-q" tabIndex={-1}>{card.q}</h2>
        {revealed ? <>
          {typed.trim() && <div className={styles.mine} data-testid="rv-mine">
            <span className={styles.small} data-testid="rv-mine-label">{t('review.mine')}</span>
            <span className={styles.echo} data-testid="rv-mine-text">{typed}</span>
          </div>}
          <AnswerBlock key={`${card.id}:${index}`} card={card} sourceId={card.sourceId}
            onGenerate={onGenerateFollowup} onStateChange={onFollowupStateChange} />
          <div className={styles.foot} data-testid="fx-foot">
            <span className={styles.small} data-testid="rv-src">{reviewSource(card)}</span>
            <TextButton data-testid="fx-mark" onClick={() => onMark?.()}>{t('review.mark')}</TextButton>
          </div>
        </> : <>
          <label className={styles.small} htmlFor={inputId} data-testid="rv-input-label">{t('review.input.label')}</label>
          <textarea className={styles.input} id={inputId} data-testid="rv-input" value={typed}
            readOnly={!onType} onChange={event => onType?.(event.target.value)} />
          <div className={styles.foot} data-testid="fx-foot">
            <Button onClick={onReveal} data-testid="rv-reveal">{t('review.reveal')}
              <KeyCap className={styles.keycap} data-testid="rv-reveal-kbd">{t('review.reveal.key')}</KeyCap>
            </Button>
            <TextButton data-testid="fx-mark" onClick={() => onMark?.()}>{t('review.mark')}</TextButton>
          </div>
        </>}
      </section>
      {revealed && intervals && <Ratings intervals={intervals} onRate={onRate} />}
      {stepLine}
      <p className={`${styles.small} ${styles.keys}`} data-testid="rv-keys">{t('review.keys')}</p>
    </>}
  </div>;
}
