'use client';

import { KeyCap } from '@/components/ui/KeyCap';
import { t } from '@/copy/zh-CN';
import { stepText } from '@/lib/derive/review';
import type { ReviewStepView } from '@/lib/view/types';
import styles from './StepLine.module.css';

const ERROR_STATES = new Set<ReviewStepView['state']>(['undo-failed', 'mark-failed', 'mark-stale', 'refused', 'refused-day']);

export function StepLine({ step, end, onUndo }: {
  step: ReviewStepView;
  end: boolean;
  onUndo?: () => void;
}) {
  const error = ERROR_STATES.has(step.state);
  const canUndo = !!onUndo && (step.state === 'rated' || step.state === 'marked' || step.state === 'undo-failed' || !!step.last);
  const last = step.last;
  return <p className={styles.step} data-testid="fx-step" data-state={step.state}>
    <span className={`${styles.text} ${error ? styles.error : ''}`} data-testid="fx-step-text">
      {stepText(step, end)}
    </span>
    {last && <span className={styles.last} data-testid="fx-step-last">{stepText(last, end)}</span>}
    {canUndo && <button type="button" className={styles.undo} data-testid="fx-undo" onClick={() => onUndo?.()}>
      {t('review.undo')}
      <KeyCap className={styles.kbd} data-testid="fx-undo-kbd">{t('review.undo.key')}</KeyCap>
    </button>}
  </p>;
}
