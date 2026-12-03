import { Box } from '@/components/ui/Box';
import { t } from '@/copy/zh-CN';
import { forecastColumns } from '@/lib/derive/today';
import { formatInt } from '@/lib/format/number';
import type { TodayView } from '@/lib/view/types';
import today from './TodayScreen.module.css';
import styles from './Forecast.module.css';

export function Forecast({ view }: { view: TodayView }) {
  const columns = forecastColumns(view);
  const total = columns.reduce((sum, column) => sum + column.value, 0);
  return <Box data-testid="td-fc">
    <div className={today.keyValue}>
      <span className={today.small}>{t('today.forecast.label')}</span>
      <span className={today.small} data-testid="td-fc-total">{t('today.forecast.total', { count: formatInt(total) })}</span>
    </div>
    <div className={styles.chart}>
      {columns.map(column => (
        <div key={column.day} className={styles.column} data-testid="td-fc-col" data-value={column.value}>
          <span className={styles.value} data-testid="td-fc-value">{formatInt(column.value)}</span>
          {column.height !== null && <span className={styles.bar} data-testid="td-fc-bar" style={{ height: column.height }} />}
          <span data-testid="td-fc-day">{column.day}</span>
        </div>
      ))}
    </div>
  </Box>;
}
