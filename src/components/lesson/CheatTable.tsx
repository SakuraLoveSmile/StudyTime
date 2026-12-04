import { cheatRows } from '@/lib/derive/lesson';
import { t } from '@/copy/zh-CN';
import type { LessonView } from '@/lib/view/types';
import styles from './CheatTable.module.css';

export function CheatTable({ sections }: { sections: LessonView['sections'] }) {
  return <>
    <div className={styles.table} role="table" aria-label={t('lesson.view.cheat')} data-testid="ls-cheat">
      {cheatRows(sections).map(card =>
        <div key={card.id} role="row" id={card.anchor} className={styles.row} data-testid="ls-cheat-row">
          <span role="cell" className={styles.question} data-testid="ls-cheat-q">{card.q}</span>
          <span role="cell" data-testid="ls-cheat-a">{card.one}</span>
        </div>)}
    </div>
    <p className={styles.note} data-testid="ls-cheat-note">{t('lesson.cheat.note')}</p>
  </>;
}
