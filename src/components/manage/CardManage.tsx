'use client';

import { useEffect, useRef, useState } from 'react';
import { t } from '@/copy/zh-CN';
import { deleteCard, pauseCard } from '@/app/actions/manage';
import { Button } from '@/components/ui/Button';
import type { CardView } from '@/lib/view/types';
import { ManageModal } from './ManageModal';
import styles from './CardManage.module.css';

interface Props {
  card: CardView;
  sourceId: string;
  paused: boolean;
  initial?: 'menu' | 'delete';
  onPaused: (paused: boolean) => void;
  onDeleted: (cardId: string) => void;
}

export function CardManage({ card, sourceId, paused, initial, onPaused, onDeleted }: Props) {
  const [menuOpen, setMenuOpen] = useState(initial === 'menu');
  const [dialogOpen, setDialogOpen] = useState(initial === 'delete');
  const [error, setError] = useState('');
  const [dialogError, setDialogError] = useState('');
  const manageRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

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

  function closeMenu() {
    setMenuOpen(false);
    manageRef.current?.focus();
  }

  async function togglePause() {
    const next = !paused;
    setError('');
    const result = await pauseCard(card.id, next);
    if (!result.ok) {
      setError(t(next ? 'card.pause.failed' : 'card.resume.failed'));
      closeMenu();
      return;
    }
    setMenuOpen(false);
    onPaused(next);
    manageRef.current?.focus();
  }

  function openDelete() {
    setMenuOpen(false);
    manageRef.current?.focus();
    setError('');
    setDialogError('');
    setDialogOpen(true);
  }

  function onMenuKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu();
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

  return <div className={styles.wrap}>
    <button ref={manageRef} type="button" className={styles.manage} data-testid="mg-card-manage"
      aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
      {t('action.manage')}
    </button>
    {menuOpen && <div ref={menuRef} className={styles.menu} role="menu" aria-label={t('card.menu.label')}
      data-testid="mg-card-menu" onKeyDown={onMenuKeyDown}>
      <button type="button" role="menuitem" className={styles.item} data-testid={paused ? 'mg-card-resume' : 'mg-card-pause'}
        onClick={() => void togglePause()}>{t(paused ? 'card.resume' : 'card.pause')}</button>
      <button type="button" role="menuitem" className={`${styles.item} ${styles.danger}`}
        data-testid="mg-card-delete" onClick={openDelete}>{t('card.delete')}</button>
    </div>}
    {error && <p className={styles.error}>{error}</p>}
    {dialogOpen && <ManageModal testId="mg-card-confirm" title={t('card.delete.title')}
      titleTestId="mg-card-confirm-title" bodyTestId="mg-card-confirm-body"
      keys={t('confirm.keys')} keysTestId="mg-confirm-keys" actionsTestId="mg-card-confirm-actions"
      initialFocusRef={cancelRef} onClose={() => setDialogOpen(false)}
      actions={<>
        <Button variant="ghost" data-testid="mg-card-confirm-cancel" onClick={() => setDialogOpen(false)}>{t('action.cancel')}</Button>
        <Button variant="danger" data-testid="mg-card-confirm-ok" onClick={() => void confirmDelete()}>{t('action.delete')}</Button>
      </>}>
      <div className={styles.target} data-testid="mg-card-confirm-target">{card.q}</div>
      <p className={styles.warning} data-testid="mg-card-confirm-warn">{t('card.delete.warning')}</p>
      {dialogError && <p className={styles.error}>{dialogError}</p>}
    </ManageModal>}
  </div>;

  async function confirmDelete() {
    setDialogError('');
    const result = await deleteCard(sourceId, card.id);
    if (!result.ok) {
      setDialogError(t('card.delete.failed'));
      return;
    }
    setDialogOpen(false);
    onDeleted(card.id);
  }
}