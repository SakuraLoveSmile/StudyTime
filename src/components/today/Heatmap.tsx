import { BigNumber } from '@/components/ui/BigNumber';
import { Box } from '@/components/ui/Box';
import { t } from '@/copy/zh-CN';
import { heatCells } from '@/lib/derive/today';
import { formatInt } from '@/lib/format/number';
import type { TodayView } from '@/lib/view/types';
import today from './TodayScreen.module.css';
import styles from './Heatmap.module.css';

export function Heatmap({ view }: { view: TodayView }) {
  const cells = heatCells(view);
  return <Box data-testid="td-streak">
    <div className={today.keyValue}>
      <span className={today.small}>{t('today.streak.label')}</span>
      <span><BigNumber data-testid="td-streak-num">{formatInt(view.streak)}</BigNumber>{' '}{t('today.streak.unit')}</span>
    </div>
    <div className={styles.heat} data-testid="td-heat" data-count={cells.length}>
      {cells.map((level, day) => <i key={day} data-l={level} />)}
    </div>
  </Box>;
}
