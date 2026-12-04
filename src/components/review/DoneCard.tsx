import { BigNumber } from '@/components/ui/BigNumber';
import { Button } from '@/components/ui/Button';
import { t } from '@/copy/zh-CN';
import { formatInt } from '@/lib/format/number';
import type { ReviewView } from '@/lib/view/types';
import shared from './ReviewScreen.module.css';
import styles from './DoneCard.module.css';

export function DoneCard({ done }: { done: NonNullable<ReviewView['done']> }) {
  return <section className={`${shared.card} ${styles.done}`} data-testid="rv-done">
    <h2 className={shared.question} data-testid="rv-done-title">{t('review.done.title')}</h2>
    <div className={styles.stats}>
      {(['count', 'good', 'tomorrow'] as const).map(key => <div className={styles.stat} data-testid="rv-done-stat" key={key}>
        <BigNumber data-testid="rv-done-num">{formatInt(done[key])}</BigNumber>
        <span className={shared.small} data-testid="rv-done-label">{t(`review.done.${key}`)}</span>
      </div>)}
    </div>
    <div className={shared.actions}><Button href="/" data-testid="rv-done-home">{t('action.home')}</Button></div>
  </section>;
}
