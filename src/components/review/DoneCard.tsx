import { BigNumber } from '@/components/ui/BigNumber';
import { Button } from '@/components/ui/Button';
import { t } from '@/copy/zh-CN';
import { formatInt } from '@/lib/format/number';
import type { ReviewView } from '@/lib/view/types';
import shared from './ReviewScreen.module.css';
import styles from './DoneCard.module.css';

export function DoneCard({ done, left = 0, moreFailed, onMore }: {
  done: NonNullable<ReviewView['done']>;
  left?: number;
  moreFailed?: boolean;
  onMore?: () => void;
}) {
  return <section className={`${shared.card} ${styles.done}`} data-testid="rv-done">
    <h2 className={`${shared.question} ${styles.title}`} data-testid="rv-done-title" tabIndex={-1}>{t('review.done.title')}</h2>
    <div className={styles.stats}>
      {(['count', 'good', 'tomorrow'] as const).map(key => <div className={styles.stat} data-testid="rv-done-stat" key={key}>
        <BigNumber data-testid="rv-done-num">{formatInt(done[key])}</BigNumber>
        <span className={shared.small} data-testid="rv-done-label">{t(`review.done.${key}`)}</span>
      </div>)}
    </div>
    <div className={`${shared.actions} ${styles.row}`}>
      <Button href="/" data-testid="rv-done-home">{t('action.home')}</Button>
      {left > 0 && <Button variant="ghost" data-testid="fx-more" onClick={() => onMore?.()}>
        {t('review.more', { count: formatInt(left) })}
      </Button>}
      {moreFailed && <span className={shared.moreErr} data-testid="fx-more-err">{t('review.more.failed')}</span>}
    </div>
  </section>;
}
