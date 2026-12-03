import { Box } from '@/components/ui/Box';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { t } from '@/copy/zh-CN';
import { deckRows } from '@/lib/derive/today';
import type { TodayView } from '@/lib/view/types';
import today from './TodayScreen.module.css';
import styles from './DeckList.module.css';

export function DeckList({ view }: { view: TodayView }) {
  return <Box data-testid="td-decks">
    <span className={today.small}>{t('today.decks.label')}</span>
    <div className={today.list}>
      {deckRows(view).map(row => (
        <div key={row.id} className={styles.deck} data-testid="td-deck-row">
          <div className={today.keyValue}>
            <span className={styles.identity}>
              <span className={styles.name} data-testid="td-deck-name">{row.name}</span>
              <span className={styles.stat} data-testid="td-deck-count">{row.count}</span>
            </span>
            <span className={styles.stat} data-testid="td-deck-pct">{row.percent}</span>
          </div>
          <ProgressBar value={row.value} data-testid="td-deck-bar" data-value={row.value} aria-label={row.name} />
        </div>
      ))}
    </div>
  </Box>;
}
