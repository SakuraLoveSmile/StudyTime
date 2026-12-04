import { t } from '@/copy/zh-CN';
import type { LessonView } from '@/lib/view/types';
import styles from './Summary.module.css';

export function Summary({ items }: { items: LessonView['summary'] }) {
  return <div className={styles.summary} data-testid="ls-sum">
    <strong data-testid="ls-sum-title">{t('lesson.summary.title')}</strong>
    <ol>{items.map((item, i) => <li key={i} data-testid="ls-sum-item">{item}</li>)}</ol>
  </div>;
}
