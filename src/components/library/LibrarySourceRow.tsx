'use client';

import { useEffect, useRef, useState } from 'react';
import { ListRow } from '@/components/ui/ListRow';
import { StatusText } from '@/components/ui/StatusText';
import { t } from '@/copy/zh-CN';
import type { LibraryRow } from '@/lib/derive/library';
import styles from './LibrarySourceRow.module.css';

export function LibrarySourceRow({ row, initialMenuOpen, onMove, onRename, onDelete }: {
  row: LibraryRow;
  initialMenuOpen?: boolean;
  onMove: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(!!initialMenuOpen);
  const [above, setAbove] = useState(false);
  const manageRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || manageRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [menuOpen]);

  function openMenu() {
    const rect = manageRef.current?.getBoundingClientRect();
    setAbove(rect ? window.innerHeight - rect.bottom < 220 : false);
    setMenuOpen(true);
  }

  function closeMenu(focus = false) {
    setMenuOpen(false);
    if (focus) manageRef.current?.focus();
  }

  function choose(action: () => void) {
    closeMenu(true);
    action();
  }

  function onMenuKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    if (event.key === 'ArrowDown') next = items[(current + 1) % items.length];
    if (event.key === 'ArrowUp') next = items[(current - 1 + items.length) % items.length];
    if (event.key === 'Home') next = items[0];
    if (event.key === 'End') next = items[items.length - 1];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  const running = row.state === 'running';
  return <div className={styles.rowWrap} data-testid="mg-source-row" data-source-id={row.id}
    data-deck-id={row.deckId} data-state={row.state}>
    <ListRow href={row.href} data-testid="lb-row" data-state={row.state}
      title={<span className={styles.text} data-testid="lb-row-title">{row.title}</span>}
      meta={<span className={`${styles.text} ${styles.metaAccent}`} data-testid="lb-row-meta">{row.meta}</span>}
      status={<StatusText state={row.state} data-testid="lb-row-status">{row.status}</StatusText>} />
    {!running && <button ref={manageRef} type="button" className={styles.manage} data-testid="mg-source-manage"
      aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => menuOpen ? closeMenu() : openMenu()}>
      {t('action.manage')}
    </button>}
    {!running && menuOpen && <div ref={menuRef} className={`${styles.menu} ${above ? styles.above : ''}`}
      role="menu" aria-label={t('source.menu.label')} data-testid="mg-source-menu" onKeyDown={onMenuKeyDown}>
      <button type="button" role="menuitem" className={styles.item} data-testid="mg-source-move"
        onClick={() => choose(onMove)}>{t('source.move')}</button>
      <button type="button" role="menuitem" className={styles.item} data-testid="mg-source-rename"
        onClick={() => choose(onRename)}>{t('source.rename')}</button>
      <button type="button" role="menuitem" className={`${styles.item} ${styles.danger}`}
        data-testid="mg-source-delete" onClick={() => choose(onDelete)}>{t('source.delete')}</button>
    </div>}
  </div>;
}