import { ListRow } from '@/components/ui/ListRow';
import { StatusText } from '@/components/ui/StatusText';
import type { LibraryGroupView } from '@/lib/derive/library';
import styles from './LibraryGroup.module.css';

export function LibraryGroup({ group }: { group: LibraryGroupView }) {
  return <section className={styles.group} data-testid="lb-group" data-deck={group.deck}>
    <header className={styles.header}>
      <h2 className={styles.name} data-testid="lb-group-name">{group.deck}</h2>
      <span className={styles.meta} data-testid="lb-group-meta">{group.meta}</span>
    </header>
    <div className={styles.group}>{group.rows.map(row =>
      <ListRow key={row.id} href={row.href} data-testid="lb-row" data-state={row.state}
        title={<span className={styles.text} data-testid="lb-row-title">{row.title}</span>}
        meta={<span className={styles.text} data-testid="lb-row-meta">{row.meta}</span>}
        status={<StatusText state={row.state} data-testid="lb-row-status">{row.status}</StatusText>} />
    )}</div>
  </section>;
}
