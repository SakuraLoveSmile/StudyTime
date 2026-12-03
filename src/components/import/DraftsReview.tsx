import { useState } from 'react';
import { t } from '@/copy/zh-CN';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { adoptCount, draftRows } from '@/lib/derive/import';
import { formatInt } from '@/lib/format/number';
import type { ImportView } from '@/lib/view/types';
import styles from './DraftsReview.module.css';

interface Props {
  view: ImportView;
  total: number;
  pending: boolean;
  onAdopt: (ids: string[]) => void;
  onOpenLesson?: () => void;
}

export function DraftsReview({ view, total, pending, onAdopt, onOpenLesson }: Props) {
  const rows = draftRows(view);
  const [overrides, setOverrides] = useState(() => new Map<string, boolean>());
  const checked = new Set(rows.filter(row => overrides.get(row.id) ?? row.verified).map(row => row.id));
  const count = adoptCount(total, rows, checked);
  return <section className={styles.drafts} data-testid="im-drafts">
    <div className={styles.head}>
      <strong data-testid="im-dr-title">{t('import.drafts.title', { count: formatInt(total) })}</strong>
      <span className={styles.hint} data-testid="im-dr-hint">{t('import.drafts.hint')}</span>
    </div>
    {rows.map(row => <div key={row.id} className={styles.row} data-testid="im-dr-row" data-verified={row.verified}>
      <button type="button" role="checkbox" aria-label={row.q} aria-checked={checked.has(row.id)}
        className={styles.check} data-testid="im-dr-check" data-checked={checked.has(row.id)}
        onClick={() => setOverrides(previous => new Map(previous).set(row.id, !(previous.get(row.id) ?? row.verified)))} />
      <div className={styles.body}>
        <span className={styles.question} data-testid="im-dr-q">{row.q}</span><br />
        <span className={styles.answer} data-testid="im-dr-a">{row.a}</span>
        <span className={styles.quote} data-testid="im-dr-quote">{row.quotePrefix}{row.quote}</span>
      </div>
      <Chip disabled data-testid="im-dr-edit">{t('import.drafts.edit')}</Chip>
    </div>)}
    <div className={styles.actions} data-testid="im-dr-actions">
      <Button disabled={pending || count === 0} data-count={count} data-testid="im-dr-adopt"
        onClick={() => onAdopt([...checked])}>{t('import.drafts.adopt', { count: formatInt(count) })}</Button>
      <Button variant="ghost" data-testid="im-dr-open" onClick={onOpenLesson}>{t('import.drafts.open')}</Button>
    </div>
  </section>;
}
