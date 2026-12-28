'use client';

import { useRef, useState } from 'react';
import type { ManageResult } from '@/app/actions/manage';
import { Button } from '@/components/ui/Button';
import { t } from '@/copy/zh-CN';
import { deckNameValid, nameKey } from '@/lib/derive/deck-name';
import { formatInt } from '@/lib/format/number';
import type { DeckSummary, SourceSummary } from '@/lib/view/types';
import { ManageModal } from './ManageModal';
import styles from './ManageModal.module.css';

interface DialogProps {
  onClose: () => void;
}

export function RenameDeckDialog({ deck, otherDeckNames, initialName, onClose, onRename }: DialogProps & {
  deck: DeckSummary;
  otherDeckNames: string[];
  initialName?: string;
  onRename: (name: string) => Promise<ManageResult>;
}) {
  const [name, setName] = useState(initialName ?? deck.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const trimmed = name.trim();
  const conflict = otherDeckNames.some((other) => nameKey(other) === nameKey(trimmed));
  const canSave = deckNameValid(trimmed) && !conflict && trimmed !== deck.name && !saving;
  // The server also rejects conflicts (for example when the client list is stale).
  const message = conflict ? t('deck.rename.conflict') : error;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError('');
    const result = await onRename(trimmed);
    if (!result.ok) {
      setSaving(false);
      setError(t(result.reason === 'conflict' ? 'deck.rename.conflict' : 'deck.rename.failed'));
      return;
    }
    onClose();
  }

  return <ManageModal testId="mg-rename" title={t('deck.rename.title')} titleTestId="mg-rename-title"
    bodyTestId="mg-rename-body" keys={t('rename.keys')} keysTestId="mg-rename-keys" initialFocusRef={inputRef} onClose={onClose}
    actionsTestId="mg-rename-actions"
    actions={<>
      <Button variant="ghost" data-testid="mg-rename-cancel" onClick={onClose}>{t('action.cancel')}</Button>
      <Button data-testid="mg-rename-save" disabled={!canSave} onClick={() => void save()}>{t('action.save')}</Button>
    </>}>
    <div className={styles.field}>
      <label className={styles.label} htmlFor="mg-rename-input" data-testid="mg-rename-label">{t('deck.rename.label')}</label>
      <input ref={inputRef} id="mg-rename-input" className={styles.input} data-testid="mg-rename-input"
        value={name} onChange={(event) => { setName(event.target.value); setError(''); }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void save();
          }
        }} />
    </div>
    {message && <p className={styles.error} data-testid="mg-rename-error">{message}</p>}
    <p className={styles.hint} data-testid="mg-rename-hint">{t('deck.rename.hint')}</p>
  </ManageModal>;
}

export function MoveSourceDialog({ source, currentDeck, decks, onClose, onMove }: DialogProps & {
  source: Pick<SourceSummary, 'id' | 'title' | 'cards'>;
  currentDeck: DeckSummary;
  decks: DeckSummary[];
  onMove: (deckId: string) => Promise<ManageResult>;
}) {
  const targets = decks.filter((deck) => deck.id !== currentDeck.id);
  const [target, setTarget] = useState(targets[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const selectRef = useRef<HTMLSelectElement>(null);
  const canMove = !!target && !saving;
  const selected = targets.find((deck) => deck.id === target);

  async function move() {
    if (!canMove) return;
    setSaving(true);
    setError('');
    const result = await onMove(target);
    if (!result.ok) {
      setSaving(false);
      setError(t('source.move.failed'));
      return;
    }
    onClose();
  }

  return <ManageModal testId="mg-move" title={t('source.move.title')} titleTestId="mg-move-title"
    bodyTestId="mg-move-body" keys={t('confirm.keys')} keysTestId="mg-move-keys" initialFocusRef={selectRef}
    actionsTestId="mg-move-actions" onClose={onClose}
    actions={<>
      <Button variant="ghost" data-testid="mg-move-cancel" onClick={onClose}>{t('action.cancel')}</Button>
      <Button data-testid="mg-move-ok" disabled={!canMove} onClick={() => void move()}>{t('action.move')}</Button>
    </>}>
    <div className={styles.field}>
      <label className={styles.label} htmlFor="mg-move-select" data-testid="mg-move-label">{t('source.move.label')}</label>
      <div className={styles.selectWrap}>
        <select ref={selectRef} id="mg-move-select" className={styles.select} data-testid="mg-move-select"
          value={target} onChange={(event) => { setTarget(event.target.value); setError(''); }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void move();
            }
          }}>
          {targets.map((deck) => <option key={deck.id} value={deck.id}>{deck.name}</option>)}
        </select>
        <span className={styles.selectValue} aria-hidden="true" data-value={selected?.name ?? ''}>
          <span className={styles.selectArrow} />
        </span>
      </div>
    </div>
    <p className={styles.hint} data-testid="mg-move-hint">{t('source.move.hint')}</p>
    <p className={styles.sourceLine} data-testid="mg-move-source">
      {t('source.move.source', { title: source.title, deck: currentDeck.name })}
    </p>
    {error && <p className={styles.error}>{error}</p>}
  </ManageModal>;
}

export function DeleteSourceDialog({ source, deck, lastInDeck, onClose, onDelete }: DialogProps & {
  source: Pick<SourceSummary, 'id' | 'title' | 'cards' | 'own'>;
  deck: DeckSummary;
  /** SPEC §4 / B-MG-16 / PD16: the theme impact note only applies when the deck loses its last source. */
  lastInDeck: boolean;
  onDelete: () => Promise<ManageResult>;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);

  async function remove() {
    if (deleting) return;
    setDeleting(true);
    setError('');
    const result = await onDelete();
    if (!result.ok) {
      setDeleting(false);
      setError(t('source.delete.failed'));
      return;
    }
    onClose();
  }

  return <ManageModal testId="mg-source-confirm" title={t('source.delete.title')}
    titleTestId="mg-source-confirm-title" bodyTestId="mg-source-confirm-body"
    keys={t('confirm.keys')} keysTestId="mg-confirm-keys" actionsTestId="mg-source-confirm-actions"
    initialFocusRef={cancelRef} onClose={onClose}
    actions={<>
      <Button variant="ghost" data-testid="mg-source-confirm-cancel" onClick={onClose}>{t('action.cancel')}</Button>
      <Button variant="danger" data-testid="mg-source-confirm-ok" onClick={() => void remove()}>{t('source.delete')}</Button>
    </>}>
    <div className={styles.target} data-testid="mg-source-confirm-target">{source.title}</div>
    <p className={styles.warning} data-testid="mg-source-confirm-warn">
      {t('source.delete.warning', { cards: formatInt(source.cards ?? 0) })}
    </p>
    {!!source.own && <p className={styles.warning} data-testid="fx-source-own">
      {t('source.delete.own', { count: formatInt(source.own) })}
    </p>}
    {lastInDeck && <p className={styles.theme} data-testid="mg-source-confirm-theme">{t('source.delete.theme', { deck: deck.name })}</p>}
    {error && <p className={styles.error}>{error}</p>}
  </ManageModal>;
}