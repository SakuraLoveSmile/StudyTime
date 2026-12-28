import { Button } from '@/components/ui/Button';
import { t } from '@/copy/zh-CN';
import { emptyBody } from '@/lib/derive/review';
import { formatInt } from '@/lib/format/number';
import shared from './ReviewScreen.module.css';
import styles from './EmptyCard.module.css';

export function EmptyCard({ nextDue, left = 0, moreFailed, onMore }: {
  nextDue: number;
  left?: number;
  moreFailed?: boolean;
  onMore?: () => void;
}) {
  return <section className={shared.card} data-testid="rv-empty">
    <h2 className={shared.question} data-testid="rv-empty-title" tabIndex={-1}>
      {left > 0 ? t('today.title', { due: formatInt(left) }) : t('review.empty.title')}
    </h2>
    {left === 0 && <p className={styles.body} data-testid="rv-empty-body">{emptyBody(nextDue)}</p>}
    <div className={shared.actions}>
      {left > 0
        ? <Button data-testid="fx-more" onClick={() => onMore?.()}>
          {t('review.more', { count: formatInt(left) })}
        </Button>
        : <Button href="/import" data-testid="rv-empty-import">{t('action.import')}</Button>}
      <Button href="/" variant="ghost" data-testid="rv-empty-home">{t('action.home')}</Button>
      {moreFailed && <span className={shared.moreErr} data-testid="fx-more-err">{t('review.more.failed')}</span>}
    </div>
  </section>;
}
