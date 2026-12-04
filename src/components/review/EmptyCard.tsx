import { Button } from '@/components/ui/Button';
import { t } from '@/copy/zh-CN';
import { emptyBody } from '@/lib/derive/review';
import shared from './ReviewScreen.module.css';
import styles from './EmptyCard.module.css';

export function EmptyCard({ nextDue }: { nextDue: number }) {
  return <section className={shared.card} data-testid="rv-empty">
    <h2 className={shared.question} data-testid="rv-empty-title">{t('review.empty.title')}</h2>
    <p className={styles.body} data-testid="rv-empty-body">{emptyBody(nextDue)}</p>
    <div className={shared.actions}>
      <Button href="/import" data-testid="rv-empty-import">{t('action.import')}</Button>
      <Button href="/" variant="ghost" data-testid="rv-empty-home">{t('action.home')}</Button>
    </div>
  </section>;
}
