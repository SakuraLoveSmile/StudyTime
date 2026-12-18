import { Fragment } from 'react';
import { t } from '@/copy/zh-CN';
import { logLines, summaryText } from '@/lib/derive/import';
import type { ImportMode, ImportView } from '@/lib/view/types';
import styles from './LogPanel.module.css';

interface Props {
  view: ImportView;
  mode: ImportMode;
  showBrowserAction?: boolean;
  onBrowserRetry?: () => void;
}

export function LogPanel({ view, mode, showBrowserAction = false, onBrowserRetry }: Props) {
  const lines = logLines(view);
  const summary = summaryText(view);
  return <section className={styles.panel} data-testid="im-log" data-phase={view.phase === 'idle' ? mode : view.phase}>
    {view.phase === 'idle' && <div className={styles.dim} data-testid="im-log-ph">{t('import.log.placeholder')}</div>}
    {lines.map(line => <Fragment key={line.step}>
      <div className={styles.line} data-status={line.status} data-testid="im-log-line">
        <span className={styles.status} data-testid="im-log-status">{line.glyph}</span>
        <span className={styles.key} data-testid="im-log-key">{line.name}</span>
        <span className={styles.detail} data-testid="im-log-detail">
          <span className={styles.detailText} data-testid="im-log-detail-text">{line.detail}</span>
          {showBrowserAction && line.status === 'err' && (
            <button type="button" className={styles.action} data-testid="im-log-browser-action"
              onClick={() => onBrowserRetry?.()}>{t('import.log.browser.action')}</button>
          )}
        </span>
        {line.time && <span className={styles.time} data-testid="im-log-time">{line.time}</span>}
      </div>
      {line.browserFailed && <div className={styles.note} data-testid="im-log-browser-failed">{t('import.log.browser.failed')}</div>}
    </Fragment>)}
    {summary && <div className={styles.dim} data-testid="im-log-sum">{summary}</div>}
  </section>;
}
