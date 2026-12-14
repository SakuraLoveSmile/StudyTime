'use client';

import type { LibraryGroupView, LibraryRow } from '@/lib/derive/library';
import { LibrarySourceRow } from './LibrarySourceRow';
import styles from './LibraryGroup.module.css';

export function LibraryGroup({ group, initialSourceId, onMove, onRename, onDelete }: {
  group: LibraryGroupView;
  initialSourceId?: string;
  onMove: (row: LibraryRow) => void;
  onRename: (row: LibraryRow) => void;
  onDelete: (row: LibraryRow) => void;
}) {
  return <section className={styles.group} data-testid="lb-group" data-deck={group.deck}>
    <header className={styles.header}>
      <h2 className={styles.name} data-testid="lb-group-name">{group.deck}</h2>
      <span className={styles.meta} data-testid="lb-group-meta">{group.meta}</span>
    </header>
    <div className={styles.group}>{group.rows.map(row =>
      <LibrarySourceRow key={row.id} row={row} initialMenuOpen={row.id === initialSourceId}
        onMove={() => onMove(row)} onRename={() => onRename(row)} onDelete={() => onDelete(row)} />
    )}</div>
  </section>;
}