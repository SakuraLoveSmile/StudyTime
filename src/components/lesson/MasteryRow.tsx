import { masteryRow } from '@/lib/derive/lesson';
import type { LessonView } from '@/lib/view/types';
import styles from './MasteryRow.module.css';

export function MasteryRow({ mastery }: { mastery: LessonView['mastery'] }) {
  const { items, total } = masteryRow(mastery);
  return <div className={styles.row} data-testid="ls-mast">
    {items.map(item => <span key={item.level} className={styles.chip}
      data-level={item.level} data-testid="ls-mast-item">{item.text}</span>)}
    <span className={styles.total} data-testid="ls-mast-total">{total}</span>
  </div>;
}
