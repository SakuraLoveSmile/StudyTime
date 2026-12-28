import { Button } from '@/components/ui/Button';
import { EmptyBlock } from '@/components/ui/EmptyBlock';
import { t } from '@/copy/zh-CN';
import { header } from '@/lib/derive/today';
import { formatTodayLine } from '@/lib/format/date';
import type { TodayView } from '@/lib/view/types';
import { DeckList } from './DeckList';
import { Forecast } from './Forecast';
import { Heatmap } from './Heatmap';
import { RecentList } from './RecentList';
import { MarkedNotice } from './MarkedNotice';
import styles from './TodayScreen.module.css';

export function TodayScreen({ view }: { view: TodayView }) {
  const content = header(view);
  const date = <p className={styles.small} data-testid="td-date">{formatTodayLine(view.now)}</p>;

  if (!content) {
    return <>
      {date}
      <EmptyBlock data-testid="td-empty" titleTestId="td-empty-title" bodyTestId="td-empty-body"
        title={t('today.empty.title')} body={t('today.empty.body')}
        action={<Button href="/import" data-testid="td-empty-cta">{t('today.empty.cta')}</Button>} />
    </>;
  }
  return <>
    <header className={styles.header} data-testid="td-head">
      <div className={styles.heading}>
        {date}
        <h1 className={styles.title} data-testid="td-title">{t(content.title.key, content.title.vars)}</h1>
        {content.subtitle && <p className={styles.small} data-testid="td-sub">
          {t(content.subtitle.key, content.subtitle.vars)}
        </p>}
      </div>
      {content.showStart && <Button href="/review" prefetch={false} data-testid="td-start">{t('today.start')}</Button>}
    </header>
    {!!view.marked && <MarkedNotice count={view.marked} />}
    <div className={styles.columns}><Heatmap view={view} /><Forecast view={view} /></div>
    <div className={styles.columns}><DeckList view={view} /><RecentList view={view} /></div>
  </>;
}
