'use client';

import { useState } from 'react';
import { t } from '@/copy/zh-CN';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { adoptCount, draftRows } from '@/lib/derive/import';
import { draftValues } from '@/lib/derive/draft-edit';
import { formatInt } from '@/lib/format/number';
import type { DraftEditValues, DraftRow, ImportView, InitialDraftEdit } from '@/lib/view/types';
import { DraftEditDialog } from './DraftEditDialog';
import styles from './DraftsReview.module.css';

export type { InitialDraftEdit } from '@/lib/view/types';

interface Props {
  view: ImportView;
  total: number;
  pending: boolean;
  onAdopt: (checkedIds: string[], listedIds: string[]) => void;
  onOpenLesson?: () => void;
  initialEdit?: InitialDraftEdit;
  onValidateQuote?: (quote: string) => Promise<boolean>;
  onSaveDraft?: (cardId: string, values: DraftEditValues) => Promise<DraftRow>;
  onDraftSaved?: (row: DraftRow) => void;
}

export function DraftsReview({
  view, total, pending, onAdopt, onOpenLesson, initialEdit, onValidateQuote, onSaveDraft, onDraftSaved,
}: Props) {
  const rows = draftRows(view);
  const [overrides, setOverrides] = useState(() => new Map<string, boolean>());
  const [editing, setEditing] = useState<InitialDraftEdit | null>(initialEdit ?? null);
  const checked = new Set(rows.filter(row => overrides.get(row.id) ?? row.verified).map(row => row.id));
  const count = adoptCount(total, rows, checked);
  const editCallbacks = !!(onValidateQuote && onSaveDraft);

  function openEdit(row: DraftRow) {
    if (!editCallbacks) return;
    setEditing({ row, quote: row.quote, quoteState: row.verified ? 'ok' : 'missing' });
  }

  async function saveEdit(cardId: string, values: DraftEditValues): Promise<DraftRow> {
    if (!onSaveDraft) throw new Error('draft editing unavailable');
    const updated = await onSaveDraft(cardId, values);
    setOverrides(previous => {
      const next = new Map(previous);
      next.delete(cardId);
      return next;
    });
    return updated;
  }

  return <section className={styles.drafts} data-testid="im-drafts">
    <div className={styles.head}>
      <strong data-testid="im-dr-title">{t('import.drafts.title', { count: formatInt(total) })}</strong>
      <span className={styles.hint} data-testid="im-dr-hint">{t('import.drafts.hint')}</span>
    </div>
    {rows.map(row => <div key={row.id} className={styles.row} data-testid="im-dr-row" data-verified={row.verified}
      data-followup={row.followup ? 'true' : undefined}>
      <button type="button" role="checkbox" aria-label={row.q} aria-checked={checked.has(row.id)}
        className={styles.check} data-testid="im-dr-check" data-checked={checked.has(row.id)}
        onClick={() => setOverrides(previous => new Map(previous).set(row.id, !(previous.get(row.id) ?? row.verified)))} />
      <div className={styles.body}>
        <span className={styles.question} data-testid="im-dr-q">{row.followup && <span className={styles.followup} data-testid="fu-mark">{t('import.drafts.followup')}</span>}{row.q}</span><br />
        <span className={styles.answer} data-testid="im-dr-a">{row.a}</span>
        <span className={styles.quote} data-testid="im-dr-quote">{row.quotePrefix}{row.quote}</span>
      </div>
      <Chip onClick={() => openEdit(row)} data-testid="im-dr-edit">{t('import.drafts.edit')}</Chip>
    </div>)}
    <div className={styles.actions} data-testid="im-dr-actions">
      <Button disabled={pending || count === 0} data-count={count} data-testid="im-dr-adopt"
        onClick={() => onAdopt([...checked], rows.map(row => row.id))}>{t('import.drafts.adopt', { count: formatInt(count) })}</Button>
      <Button variant="ghost" data-testid="im-dr-open" onClick={onOpenLesson}>{t('import.drafts.open')}</Button>
    </div>
    {editing && onValidateQuote && onSaveDraft && (
      <DraftEditDialog
        start={draftValues(editing.row)}
        verified={editing.row.verified}
        initialQuote={editing.quote}
        initialQuoteState={editing.quoteState}
        onValidateQuote={onValidateQuote}
        onSave={(values) => saveEdit(editing.row.id, values)}
        onSaved={(row) => onDraftSaved?.(row)}
        onClose={() => setEditing(null)}
      />
    )}
  </section>;
}