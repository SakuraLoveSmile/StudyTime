import { t } from '@/copy/zh-CN';
import { logLines, summaryText } from '@/lib/derive/import';
import type { ImportMode, ImportView } from '@/lib/view/types';
import styles from './LogPanel.module.css';

export function LogPanel({ view, mode }: { view: ImportView; mode: ImportMode }) {
  const lines = logLines(view);
  const summary = summaryText(view);
  return <section className={styles.panel} data-testid="im-log" data-phase={view.phase === 'idle' ? mode : view.phase}>
    {view.phase === 'idle' && <div className={styles.dim} data-testid="im-log-ph">{t('import.log.placeholder')}</div>}
    {lines.map(line => <div key={line.step} className={styles.line} data-status={line.status} data-testid="im-log-line">
      <span className={styles.status} data-testid="im-log-status">{line.glyph}</span>
      <span className={styles.key} data-testid="im-log-key">{line.name}</span>
      <span className={styles.detail} data-testid="im-log-detail">{line.detail}</span>
      {line.time && <span className={styles.time} data-testid="im-log-time">{line.time}</span>}
    </div>)}
    {summary && <div className={styles.dim} data-testid="im-log-sum">{summary}</div>}
  </section>;
}
