import { ProgressBar } from '@/components/ui/ProgressBar';
import { reviewProgress } from '@/lib/derive/review';
import type { ReviewCard } from '@/lib/view/types';
import styles from './Progress.module.css';

export function Progress({ index, total, card }: { index: number; total: number; card: ReviewCard }) {
  const progress = reviewProgress(index, total, card);
  return <div className={styles.progress} data-testid="rv-prog">
    <div className={styles.line}>
      <span data-testid="rv-prog-text">{progress.text}</span>
      <span data-testid="rv-prog-deck">{progress.deck}</span>
    </div>
    <ProgressBar value={progress.percent} aria-label={progress.text} data-testid="rv-prog-bar" data-value={progress.completed} />
  </div>;
}
