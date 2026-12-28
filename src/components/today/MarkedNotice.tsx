import Link from 'next/link';
import { t } from '@/copy/zh-CN';
import { markedTitle } from '@/lib/derive/review';
import styles from './MarkedNotice.module.css';

export function MarkedNotice({ count }: { count: number }) {
  return <Link href="/review/marked" prefetch={false} className={styles.notice}
    data-testid="fx-notice" data-count={count}>
    <span className={styles.texts}>
      <span className={styles.text} data-testid="fx-notice-text">{markedTitle(count)}</span>
      <span className={styles.hint} data-testid="fx-notice-hint">{t('today.marked.hint')}</span>
    </span>
    <span className={styles.go} data-testid="fx-notice-go" data-state="review">{t('today.marked.go')}</span>
  </Link>;
}
