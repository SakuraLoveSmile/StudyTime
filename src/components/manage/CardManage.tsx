'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { t } from '@/copy/zh-CN';
import { deleteCard, pauseCard } from '@/app/actions/manage';
import { handleCard, saveCardEdit } from '@/app/actions/cards';
import { validateDraftQuote } from '@/app/actions/drafts';
import { DraftEditDialog } from '@/components/import/DraftEditDialog';
import { SaveRefused } from '@/lib/derive/draft-edit';
import type { CardView, DraftEditValues } from '@/lib/view/types';
import { CardDeleteDialog } from './CardDeleteDialog';
import styles from './CardManage.module.css';

interface Props {
  card: CardView;
  sourceId: string;
  paused: boolean;
  initial?: 'menu' | 'delete';
  onPaused: (paused: boolean) => void;
  onDeleted: (cardId: string) => void;
  onMarked?: (marked: boolean) => void;
}

function editValues(card: CardView): DraftEditValues {
  return {
    q: card.q,
    one: card.one,
    ptsText: card.pts.join('\n'),
    deep: card.deep,
    quote: card.quote.text,
  };
}

export function CardManage({ card, sourceId, paused, initial, onPaused, onDeleted, onMarked }: Props) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(initial === 'menu');
  const [dialogOpen, setDialogOpen] = useState(initial === 'delete');
  const [editing, setEditing] = useState<DraftEditValues | null>(null);
  const [error, setError] = useState('');
  const manageRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const refusedGone = useRef(false);
  const marked = card.marked === true && !paused;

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
    if (next) onMarked?.(false);
    onPaused(next);
    manageRef.current?.focus();
  }

  async function back() {
    setError('');
    let result;
    try {
      result = await handleCard(card.id, 'back');
    } catch {
      result = { ok: false as const };
    }
    if (!result.ok) {
      setError(t('marked.back.failed'));
      closeMenu();
      return;
    }
    setMenuOpen(false);
    onMarked?.(false);
    router.refresh();
    manageRef.current?.focus();
  }

  function openEdit() {
    setMenuOpen(false);
    manageRef.current?.focus();
    setError('');
    setEditing(editValues(card));
  }

  function openDelete() {
    setMenuOpen(false);
    manageRef.current?.focus();
    setError('');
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
      <button type="button" role="menuitem" className={styles.item} data-testid="fx-menu-edit"
        onClick={openEdit}>{t('card.edit')}</button>
      {marked && <button type="button" role="menuitem" className={styles.item} data-testid="fx-menu-back"
        onClick={() => void back()}>{t('marked.back')}</button>}
      <button type="button" role="menuitem" className={styles.item} data-testid={paused ? 'mg-card-resume' : 'mg-card-pause'}
        onClick={() => void togglePause()}>{t(paused ? 'card.resume' : 'card.pause')}</button>
      <button type="button" role="menuitem" className={`${styles.item} ${styles.danger}`}
        data-testid="mg-card-delete" onClick={openDelete}>{t('card.delete')}</button>
    </div>}
    {error && <p className={styles.error}>{error}</p>}
    {dialogOpen && <CardDeleteDialog q={card.q}
      onClose={() => setDialogOpen(false)}
      onConfirm={async () => {
        const result = await deleteCard(sourceId, card.id);
        if (!result.ok) return false;
        onDeleted(card.id);
        return true;
      }} />}
    {editing && <DraftEditDialog
      start={editing}
      mode="edit"
      verified={card.quote.verified}
      needsQuote={!card.own}
      onValidateQuote={(quote) => validateDraftQuote(sourceId, quote)}
      onSave={async (values) => {
        const result = await saveCardEdit(card.id, values);
        if (!result.ok) {
          if (result.gone === 'card') {
            refusedGone.current = true;
            throw new SaveRefused(t('card.save.gone'));
          }
          throw new Error('save failed');
        }
        return result;
      }}
      onSaved={() => { refusedGone.current = false; onMarked?.(false); router.refresh(); }}
      onClose={() => {
        setEditing(null);
        if (refusedGone.current) {
          refusedGone.current = false;
          router.refresh();
        }
      }} />}
  </div>;
}
