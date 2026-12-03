import { Box } from '@/components/ui/Box';
import { ListRow } from '@/components/ui/ListRow';
import { StatusText } from '@/components/ui/StatusText';
import { t } from '@/copy/zh-CN';
import { recentRows } from '@/lib/derive/today';
import type { TodayView } from '@/lib/view/types';
import today from './TodayScreen.module.css';
import styles from './RecentList.module.css';

export function RecentList({ view }: { view: TodayView }) {
  return <Box data-testid="td-recent">
    <span className={today.small}>{t('today.recent.label')}</span>
    <div className={today.list}>
      {recentRows(view).map(row => (
        <ListRow key={row.id} href={row.href} data-testid="td-rec-row" data-state={row.state}
          title={<span className={styles.text} data-testid="td-rec-title">{row.title}</span>}
          meta={<span className={styles.text} data-testid="td-rec-meta">{row.meta}</span>}
          status={<StatusText state={row.state} data-testid="td-rec-status">{row.status}</StatusText>} />
      ))}
    </div>
  </Box>;
}
